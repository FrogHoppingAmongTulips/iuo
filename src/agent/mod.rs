use crate::core::links::build_client_links;
use crate::core::monitor::{
    ListeningPort, MonitorError, collect_metrics, find_port_conflicts, format_bytes, format_uptime,
    list_listening_ports, restart_xray,
};
use crate::core::xray::{
    ActiveProtocolConfig, DEFAULT_HY2_SNI, DEFAULT_REALITY_SNI, HY2_CERT_PATH, HY2_KEY_PATH,
    ProtocolKind, ProtocolSettings, XrayError, apply_xray_config, build_xray_config_json,
    ensure_xray_installed, generate_random_hex, generate_reality_keypair, generate_self_signed_tls,
};
use crate::crypto::{Crypto, CryptoError};
use crate::db::{
    Database, DbError, NewServer, ServerProtocolRecord, UpsertProtocol, VpnClientRecord,
};
use crate::ssh::{CommandOutput, RemoteExecutor, SshError};
use axum::extract::{FromRequestParts, Path, State};
use axum::http::StatusCode;
use axum::http::header::AUTHORIZATION;
use axum::http::request::Parts;
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::time::Duration;
use subtle::ConstantTimeEq;
use thiserror::Error;
use tokio::net::TcpListener;
use tokio::process::Command;
use tokio::time::timeout;
use uuid::Uuid;

pub struct LocalExecutor;

impl RemoteExecutor for LocalExecutor {
    async fn exec_with_timeout(
        &self,
        command: &str,
        command_timeout: Duration,
    ) -> Result<CommandOutput, SshError> {
        let output = timeout(
            command_timeout,
            Command::new("sh").arg("-c").arg(command).output(),
        )
        .await
        .map_err(|_| SshError::Timeout)?
        .map_err(|err| SshError::Command(err.to_string()))?;

        Ok(CommandOutput {
            stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
            exit_code: output.status.code().unwrap_or(1) as u32,
        })
    }
}

#[derive(Debug, Error)]
pub enum AgentError {
    #[error("{0}")]
    Db(#[from] DbError),
    #[error("{0}")]
    Crypto(#[from] CryptoError),
    #[error("{0}")]
    Ssh(#[from] SshError),
    #[error("{0}")]
    Monitor(#[from] MonitorError),
    #[error("{0}")]
    Xray(#[from] XrayError),
    #[error("неверный токен авторизации агента")]
    Unauthorized,
    #[error("клиент не найден")]
    ClientNotFound,
    #[error("некорректные входные данные: {0}")]
    Validation(String),
    #[error("порт {port}/{proto} уже занят процессом {process}")]
    PortInUse {
        port: u16,
        proto: String,
        process: String,
    },
}

impl IntoResponse for AgentError {
    fn into_response(self) -> Response {
        let status = match self {
            Self::Unauthorized => StatusCode::UNAUTHORIZED,
            Self::ClientNotFound => StatusCode::NOT_FOUND,
            Self::Validation(_) => StatusCode::BAD_REQUEST,
            Self::PortInUse { .. } => StatusCode::CONFLICT,
            Self::Ssh(_) | Self::Monitor(_) | Self::Xray(_) => StatusCode::BAD_GATEWAY,
            Self::Db(_) | Self::Crypto(_) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        let body = Json(serde_json::json!({ "error": self.to_string() }));
        (status, body).into_response()
    }
}

pub struct AgentState {
    pub db: Database,
    pub crypto: Crypto,
    pub token: String,
    pub server_id: i64,
    pub server_name: String,
    pub public_host: String,
}

struct BearerAuth;

impl FromRequestParts<Arc<AgentState>> for BearerAuth {
    type Rejection = AgentError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<AgentState>,
    ) -> Result<Self, Self::Rejection> {
        let header = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default();
        let Some(provided) = header.strip_prefix("Bearer ") else {
            return Err(AgentError::Unauthorized);
        };
        if !constant_time_eq_str(provided.trim(), &state.token) {
            return Err(AgentError::Unauthorized);
        }
        Ok(Self)
    }
}

#[derive(Serialize)]
struct HealthResponse {
    ok: bool,
    hostname: String,
    public_host: String,
    version: String,
}

#[derive(Serialize)]
struct ProtocolDto {
    id: String,
    title: String,
    transport: String,
    port: u16,
    enabled: bool,
}

#[derive(Serialize)]
struct SummaryResponse {
    hostname: String,
    public_host: String,
    uptime_seconds: u64,
    uptime_label: String,
    load_avg: [f64; 3],
    cpu_cores: u32,
    cpu_usage_percent: f64,
    ram_used_mb: u64,
    ram_total_mb: u64,
    ram_usage_percent: u64,
    disk_used_gb: f64,
    disk_total_gb: f64,
    disk_usage_percent: u8,
    net_rx_label: String,
    net_tx_label: String,
    xray_status: String,
    xray_version: Option<String>,
    active_protocols: usize,
    clients_count: usize,
}

#[derive(Serialize)]
struct PortItemDto {
    protocol: String,
    address: String,
    port: u16,
    process: String,
}

impl From<ListeningPort> for PortItemDto {
    fn from(p: ListeningPort) -> Self {
        Self {
            protocol: p.protocol.to_uppercase(),
            address: p.address,
            port: p.port,
            process: p.process,
        }
    }
}

#[derive(Serialize)]
struct ProtocolPortCheckDto {
    id: String,
    title: String,
    transport: String,
    port: u16,
    listening: bool,
}

#[derive(Serialize)]
struct PortsResponse {
    checks: Vec<ProtocolPortCheckDto>,
    ports: Vec<PortItemDto>,
}

#[derive(Serialize)]
struct RestartResponse {
    status: String,
}

#[derive(Serialize)]
struct ToggleProtocolResponse {
    enabled: bool,
    protocols: Vec<ProtocolDto>,
}

#[derive(Serialize)]
struct ClientDto {
    id: i64,
    name: String,
}

impl From<VpnClientRecord> for ClientDto {
    fn from(c: VpnClientRecord) -> Self {
        Self {
            id: c.id,
            name: c.name,
        }
    }
}

#[derive(Deserialize)]
struct CreateClientRequest {
    name: String,
}

#[derive(Serialize)]
struct ClientLinkDto {
    protocol: String,
    title: String,
    label: String,
    uri: String,
}

#[derive(Serialize)]
struct ClientLinksResponse {
    server_name: String,
    client_name: String,
    links: Vec<ClientLinkDto>,
}

#[derive(Serialize)]
struct AllClientLinksItem {
    client_id: i64,
    client_name: String,
    links: Vec<ClientLinkDto>,
}

pub async fn ensure_local_server_row(
    db: &Database,
    server_name: &str,
    public_host: &str,
) -> Result<i64, DbError> {
    let existing = db.list_servers().await?;
    if let Some(first) = existing.first() {
        return Ok(first.id);
    }
    let created = db
        .create_server(NewServer {
            name: server_name.to_string(),
            host: public_host.to_string(),
            port: 22,
            username: "local".to_string(),
            encrypted_private_key: String::new(),
            public_key: String::new(),
            host_fingerprint: None,
        })
        .await?;
    Ok(created.id)
}

pub fn build_agent_router(state: Arc<AgentState>) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/summary", get(summary))
        .route("/ports", get(ports))
        .route("/restart", post(restart))
        .route("/protocols", get(list_protocols))
        .route("/protocols/{kind}/toggle", post(toggle_protocol))
        .route("/clients", get(list_clients).post(create_client))
        .route("/clients/{cid}", delete(delete_client))
        .route("/clients/{cid}/links", get(client_links))
        .route("/all-links", get(all_links))
        .with_state(state)
}

pub async fn serve_agent(bind_addr: &str, state: Arc<AgentState>) -> Result<(), std::io::Error> {
    let router = build_agent_router(state);
    let listener = TcpListener::bind(bind_addr).await?;
    tracing::info!(bind = %bind_addr, "tgvpn-agent запущен");
    axum::serve(listener, router).await
}

async fn health(
    _auth: BearerAuth,
    State(state): State<Arc<AgentState>>,
) -> Result<Json<HealthResponse>, AgentError> {
    let out = LocalExecutor
        .exec("hostname 2>/dev/null || echo vps")
        .await?;
    let hostname = out.stdout.trim().to_string();
    Ok(Json(HealthResponse {
        ok: true,
        hostname: if hostname.is_empty() {
            state.server_name.clone()
        } else {
            hostname
        },
        public_host: state.public_host.clone(),
        version: env!("CARGO_PKG_VERSION").to_string(),
    }))
}

async fn summary(
    _auth: BearerAuth,
    State(state): State<Arc<AgentState>>,
) -> Result<Json<SummaryResponse>, AgentError> {
    let m = collect_metrics(&LocalExecutor).await?;
    let active_protocols = state
        .db
        .list_protocols(state.server_id)
        .await?
        .into_iter()
        .filter(|p| p.enabled != 0)
        .count();
    let clients_count = state.db.list_clients(state.server_id).await?.len();
    let ram_pct = m
        .ram_used_mb
        .saturating_mul(100)
        .checked_div(m.ram_total_mb)
        .unwrap_or(0);

    Ok(Json(SummaryResponse {
        hostname: m.hostname,
        public_host: state.public_host.clone(),
        uptime_seconds: m.uptime_seconds,
        uptime_label: format_uptime(m.uptime_seconds),
        load_avg: [m.load_avg_1m, m.load_avg_5m, m.load_avg_15m],
        cpu_cores: m.cpu_cores,
        cpu_usage_percent: m.cpu_usage_percent,
        ram_used_mb: m.ram_used_mb,
        ram_total_mb: m.ram_total_mb,
        ram_usage_percent: ram_pct,
        disk_used_gb: m.disk_used_gb,
        disk_total_gb: m.disk_total_gb,
        disk_usage_percent: m.disk_usage_percent,
        net_rx_label: format_bytes(m.net_rx_bytes),
        net_tx_label: format_bytes(m.net_tx_bytes),
        xray_status: m.xray_status.label(),
        xray_version: m.xray_version,
        active_protocols,
        clients_count,
    }))
}

async fn ports(
    _auth: BearerAuth,
    State(state): State<Arc<AgentState>>,
) -> Result<Json<PortsResponse>, AgentError> {
    let listening = list_listening_ports(&LocalExecutor).await?;
    let protocols = build_protocol_dtos(&state).await?;
    let checks = protocols
        .into_iter()
        .filter(|p| p.enabled)
        .map(|proto| {
            let transport_lower = proto.transport.to_lowercase();
            let active = listening
                .iter()
                .any(|item| item.port == proto.port && item.protocol.starts_with(&transport_lower));
            ProtocolPortCheckDto {
                id: proto.id,
                title: proto.title,
                transport: proto.transport,
                port: proto.port,
                listening: active,
            }
        })
        .collect();

    Ok(Json(PortsResponse {
        checks,
        ports: listening.into_iter().map(PortItemDto::from).collect(),
    }))
}

async fn restart(_auth: BearerAuth) -> Result<Json<RestartResponse>, AgentError> {
    let status = restart_xray(&LocalExecutor).await?;
    Ok(Json(RestartResponse {
        status: status.label(),
    }))
}

async fn list_protocols(
    _auth: BearerAuth,
    State(state): State<Arc<AgentState>>,
) -> Result<Json<Vec<ProtocolDto>>, AgentError> {
    Ok(Json(build_protocol_dtos(&state).await?))
}

async fn toggle_protocol(
    _auth: BearerAuth,
    State(state): State<Arc<AgentState>>,
    Path(kind_raw): Path<String>,
) -> Result<Json<ToggleProtocolResponse>, AgentError> {
    let kind = ProtocolKind::parse(&kind_raw)
        .ok_or_else(|| AgentError::Validation("неизвестный тип протокола".into()))?;
    let existing = state
        .db
        .get_protocol(state.server_id, kind.as_str())
        .await?;
    let enable_now = existing.as_ref().map(|r| r.enabled == 0).unwrap_or(true);

    let (port, encrypted_settings) = if enable_now {
        ensure_xray_installed(&LocalExecutor, kind == ProtocolKind::Hysteria2).await?;
        let port = existing
            .as_ref()
            .map(|r| r.port as u16)
            .unwrap_or_else(|| kind.default_port());

        let listening = list_listening_ports(&LocalExecutor).await?;
        for conflict in find_port_conflicts(&listening, port, kind.transport_proto()) {
            if conflict.process != "xray" {
                return Err(AgentError::PortInUse {
                    port,
                    proto: kind.transport_proto().to_string(),
                    process: conflict.process.clone(),
                });
            }
        }

        let settings = match existing.as_ref() {
            Some(rec) => decrypt_settings(&state.crypto, rec)?,
            None => provision_local_settings(kind).await?,
        };
        let json_settings = serde_json::to_string(&settings).map_err(XrayError::from)?;
        (port, state.crypto.encrypt(&json_settings)?)
    } else {
        let rec = existing.ok_or_else(|| AgentError::Validation("протокол не найден".into()))?;
        (rec.port as u16, rec.encrypted_settings)
    };

    let mut desired = state.db.list_protocols(state.server_id).await?;
    desired.retain(|r| r.protocol != kind.as_str());
    if enable_now {
        desired.push(ServerProtocolRecord {
            protocol: kind.as_str().to_string(),
            enabled: 1,
            port: i64::from(port),
            encrypted_settings: encrypted_settings.clone(),
        });
    }

    let active_configs = build_active_configs(&state.crypto, &desired)?;
    let clients = state.db.list_clients(state.server_id).await?;
    let config_json = build_xray_config_json(&active_configs, &clients)?;
    apply_xray_config(&LocalExecutor, &config_json, !active_configs.is_empty()).await?;

    state
        .db
        .upsert_protocol(UpsertProtocol {
            server_id: state.server_id,
            protocol: kind.as_str().to_string(),
            enabled: enable_now,
            port: i64::from(port),
            encrypted_settings,
        })
        .await?;

    let protocols = build_protocol_dtos(&state).await?;
    Ok(Json(ToggleProtocolResponse {
        enabled: enable_now,
        protocols,
    }))
}

async fn list_clients(
    _auth: BearerAuth,
    State(state): State<Arc<AgentState>>,
) -> Result<Json<Vec<ClientDto>>, AgentError> {
    let clients = state
        .db
        .list_clients(state.server_id)
        .await?
        .into_iter()
        .map(ClientDto::from)
        .collect();
    Ok(Json(clients))
}

async fn create_client(
    _auth: BearerAuth,
    State(state): State<Arc<AgentState>>,
    Json(payload): Json<CreateClientRequest>,
) -> Result<(StatusCode, Json<ClientDto>), AgentError> {
    let name = payload.name.trim();
    if name.is_empty() || name.len() > 48 {
        return Err(AgentError::Validation(
            "имя клиента должно быть от 1 до 48 символов".into(),
        ));
    }

    let uuid = Uuid::new_v4().to_string();
    let hy2_password = generate_random_hex(12);
    let client = state
        .db
        .create_client(state.server_id, name, &uuid, &hy2_password)
        .await?;

    if let Err(err) = sync_local_xray(&state).await {
        let _ = state.db.delete_client(client.id).await;
        return Err(err);
    }

    Ok((StatusCode::CREATED, Json(ClientDto::from(client))))
}

async fn delete_client(
    _auth: BearerAuth,
    State(state): State<Arc<AgentState>>,
    Path(cid): Path<i64>,
) -> Result<StatusCode, AgentError> {
    let deleted = state.db.delete_client(cid).await?;
    if !deleted {
        return Err(AgentError::ClientNotFound);
    }
    sync_local_xray(&state).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn client_links(
    _auth: BearerAuth,
    State(state): State<Arc<AgentState>>,
    Path(cid): Path<i64>,
) -> Result<Json<ClientLinksResponse>, AgentError> {
    let client = state
        .db
        .get_client(cid)
        .await?
        .ok_or(AgentError::ClientNotFound)?;
    let records = state.db.list_protocols(state.server_id).await?;
    let active = build_active_configs(&state.crypto, &records)?;
    let links = build_client_links(&state.server_name, &state.public_host, &client, &active)
        .into_iter()
        .map(|l| ClientLinkDto {
            protocol: l.protocol.as_str().to_string(),
            title: l.protocol.title().to_string(),
            label: l.label,
            uri: l.uri,
        })
        .collect();

    Ok(Json(ClientLinksResponse {
        server_name: state.server_name.clone(),
        client_name: client.name,
        links,
    }))
}

async fn all_links(
    _auth: BearerAuth,
    State(state): State<Arc<AgentState>>,
) -> Result<Json<Vec<AllClientLinksItem>>, AgentError> {
    let records = state.db.list_protocols(state.server_id).await?;
    let active = build_active_configs(&state.crypto, &records)?;
    if active.is_empty() {
        return Ok(Json(Vec::new()));
    }
    let clients = state.db.list_clients(state.server_id).await?;
    let items = clients
        .into_iter()
        .map(|client| {
            let links =
                build_client_links(&state.server_name, &state.public_host, &client, &active)
                    .into_iter()
                    .map(|l| ClientLinkDto {
                        protocol: l.protocol.as_str().to_string(),
                        title: l.protocol.title().to_string(),
                        label: l.label,
                        uri: l.uri,
                    })
                    .collect();
            AllClientLinksItem {
                client_id: client.id,
                client_name: client.name,
                links,
            }
        })
        .collect();
    Ok(Json(items))
}

async fn build_protocol_dtos(state: &AgentState) -> Result<Vec<ProtocolDto>, AgentError> {
    let records = state.db.list_protocols(state.server_id).await?;
    Ok(ProtocolKind::ALL
        .into_iter()
        .map(|kind| {
            if let Some(rec) = records.iter().find(|r| r.protocol == kind.as_str()) {
                ProtocolDto {
                    id: kind.as_str().to_string(),
                    title: kind.title().to_string(),
                    transport: kind.transport_proto().to_uppercase(),
                    port: rec.port as u16,
                    enabled: rec.enabled != 0,
                }
            } else {
                ProtocolDto {
                    id: kind.as_str().to_string(),
                    title: kind.title().to_string(),
                    transport: kind.transport_proto().to_uppercase(),
                    port: kind.default_port(),
                    enabled: false,
                }
            }
        })
        .collect())
}

async fn sync_local_xray(state: &AgentState) -> Result<(), AgentError> {
    let records = state.db.list_protocols(state.server_id).await?;
    let active = build_active_configs(&state.crypto, &records)?;
    if active.is_empty() {
        return Ok(());
    }
    let clients = state.db.list_clients(state.server_id).await?;
    let config_json = build_xray_config_json(&active, &clients)?;
    apply_xray_config(&LocalExecutor, &config_json, true).await?;
    Ok(())
}

async fn provision_local_settings(kind: ProtocolKind) -> Result<ProtocolSettings, AgentError> {
    match kind {
        ProtocolKind::VlessVision => {
            let keys = generate_reality_keypair(&LocalExecutor).await?;
            Ok(ProtocolSettings::VlessReality {
                private_key: keys.private_key,
                public_key: keys.public_key,
                short_id: generate_random_hex(8),
                sni: DEFAULT_REALITY_SNI.to_string(),
                dest: format!("{DEFAULT_REALITY_SNI}:443"),
                xhttp_path: None,
            })
        }
        ProtocolKind::VlessXhttp => {
            let keys = generate_reality_keypair(&LocalExecutor).await?;
            Ok(ProtocolSettings::VlessReality {
                private_key: keys.private_key,
                public_key: keys.public_key,
                short_id: generate_random_hex(8),
                sni: DEFAULT_REALITY_SNI.to_string(),
                dest: format!("{DEFAULT_REALITY_SNI}:443"),
                xhttp_path: Some(format!("/ray_{}", generate_random_hex(6))),
            })
        }
        ProtocolKind::Hysteria2 => {
            let tls = generate_self_signed_tls(DEFAULT_HY2_SNI)?;
            LocalExecutor
                .write_file_atomic(HY2_CERT_PATH, tls.cert_pem.as_bytes(), "644")
                .await?;
            LocalExecutor
                .write_file_atomic(HY2_KEY_PATH, tls.key_pem.as_bytes(), "600")
                .await?;
            Ok(ProtocolSettings::Hysteria2 {
                sni: DEFAULT_HY2_SNI.to_string(),
                cert_path: HY2_CERT_PATH.to_string(),
                key_path: HY2_KEY_PATH.to_string(),
                cert_sha256: tls.sha256_pin,
            })
        }
    }
}

fn build_active_configs(
    crypto: &Crypto,
    records: &[ServerProtocolRecord],
) -> Result<Vec<ActiveProtocolConfig>, AgentError> {
    let mut active = Vec::new();
    for rec in records {
        if rec.enabled == 0 {
            continue;
        }
        let Some(kind) = ProtocolKind::parse(&rec.protocol) else {
            continue;
        };
        let settings = decrypt_settings(crypto, rec)?;
        active.push(ActiveProtocolConfig {
            kind,
            port: rec.port as u16,
            settings,
        });
    }
    Ok(active)
}

fn decrypt_settings(
    crypto: &Crypto,
    rec: &ServerProtocolRecord,
) -> Result<ProtocolSettings, AgentError> {
    let plaintext = crypto.decrypt(&rec.encrypted_settings)?;
    let settings = serde_json::from_str(&plaintext).map_err(XrayError::from)?;
    Ok(settings)
}

pub fn constant_time_eq_str(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.as_bytes().ct_eq(b.as_bytes()).into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_tokens_in_constant_time() {
        assert!(constant_time_eq_str("secret-token-123", "secret-token-123"));
        assert!(!constant_time_eq_str(
            "secret-token-123",
            "secret-token-124"
        ));
        assert!(!constant_time_eq_str("short", "much-longer"));
    }

    #[tokio::test]
    async fn local_executor_runs_command_and_captures_exit_code() {
        let exec = LocalExecutor;
        let ok = exec.exec("printf 'ok-agent'").await.unwrap();
        assert!(ok.success());
        assert_eq!(ok.stdout, "ok-agent");

        let fail = exec.exec("exit 7").await.unwrap();
        assert!(!fail.success());
        assert_eq!(fail.exit_code, 7);
    }
}

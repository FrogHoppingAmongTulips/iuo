pub mod auth;

use crate::api::auth::{AuthError, TelegramUser, validate_init_data};
use crate::core::links::render_qr_png;
use crate::core::monitor::{ListeningPort, format_bytes, format_uptime};
use crate::core::xray::ProtocolKind;
use crate::core::{AppCore, CoreError, ProtocolStatusView};
use crate::db::{ServerRecord, UiStateRecord, VpnClientRecord};
use axum::extract::{FromRequestParts, Path, State};
use axum::http::header::{ACCEPT, CONTENT_TYPE, HeaderName};
use axum::http::request::Parts;
use axum::http::{Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Arc;
use tokio::net::TcpListener;
use tower_http::cors::{Any, CorsLayer};
use tower_http::services::{ServeDir, ServeFile};

const INIT_DATA_HEADER: &str = "x-telegram-init-data";

pub struct ApiState {
    pub core: AppCore,
    pub bot_token: String,
    pub admin_id: i64,
}

struct AdminAuth(TelegramUser);

impl FromRequestParts<Arc<ApiState>> for AdminAuth {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<ApiState>,
    ) -> Result<Self, Self::Rejection> {
        let raw = parts
            .headers
            .get(INIT_DATA_HEADER)
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default();
        let user = validate_init_data(raw, &state.bot_token, state.admin_id)?;
        Ok(Self(user))
    }
}

#[derive(Debug)]
struct ApiError {
    status: StatusCode,
    message: String,
}

impl ApiError {
    fn new(status: StatusCode, message: impl Into<String>) -> Self {
        Self {
            status,
            message: message.into(),
        }
    }
}

impl From<AuthError> for ApiError {
    fn from(err: AuthError) -> Self {
        let status = match err {
            AuthError::Forbidden => StatusCode::FORBIDDEN,
            _ => StatusCode::UNAUTHORIZED,
        };
        Self::new(status, err.to_string())
    }
}

impl From<CoreError> for ApiError {
    fn from(err: CoreError) -> Self {
        let status = match err {
            CoreError::ServerNotFound | CoreError::ClientNotFound => StatusCode::NOT_FOUND,
            CoreError::Validation(_) => StatusCode::BAD_REQUEST,
            CoreError::PortInUse { .. } => StatusCode::CONFLICT,
            CoreError::Ssh(_) | CoreError::Monitor(_) | CoreError::Xray(_) => {
                StatusCode::BAD_GATEWAY
            }
            CoreError::Db(_) | CoreError::Crypto(_) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        Self::new(status, err.to_string())
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let body = Json(serde_json::json!({ "error": self.message }));
        (self.status, body).into_response()
    }
}

#[derive(Serialize)]
struct ServerDto {
    id: i64,
    name: String,
    host: String,
    port: i64,
    username: String,
    host_fingerprint: Option<String>,
}

impl From<ServerRecord> for ServerDto {
    fn from(s: ServerRecord) -> Self {
        Self {
            id: s.id,
            name: s.name,
            host: s.host,
            port: s.port,
            username: s.username,
            host_fingerprint: s.host_fingerprint,
        }
    }
}

#[derive(Serialize)]
struct UiStateDto {
    active_server_id: Option<i64>,
    active_screen: String,
}

impl From<UiStateRecord> for UiStateDto {
    fn from(s: UiStateRecord) -> Self {
        Self {
            active_server_id: s.active_server_id,
            active_screen: s.active_screen,
        }
    }
}

#[derive(Serialize)]
struct UserDto {
    id: i64,
    first_name: Option<String>,
    username: Option<String>,
}

#[derive(Serialize)]
struct BootstrapResponse {
    user: UserDto,
    ui_state: UiStateDto,
    servers: Vec<ServerDto>,
}

#[derive(Deserialize)]
struct UpdateUiStateRequest {
    active_server_id: Option<i64>,
    active_screen: String,
}

#[derive(Deserialize)]
struct CreateServerRequest {
    name: String,
    host: String,
    port: Option<u16>,
    username: Option<String>,
    password: String,
}

#[derive(Serialize)]
struct ProtocolDto {
    id: String,
    title: String,
    transport: String,
    port: u16,
    enabled: bool,
}

impl From<ProtocolStatusView> for ProtocolDto {
    fn from(p: ProtocolStatusView) -> Self {
        Self {
            id: p.kind.as_str().to_string(),
            title: p.kind.title().to_string(),
            transport: p.kind.transport_proto().to_uppercase(),
            port: p.port,
            enabled: p.enabled,
        }
    }
}

#[derive(Serialize)]
struct SummaryResponse {
    server: ServerDto,
    hostname: String,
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
    server_id: i64,
    name: String,
}

impl From<VpnClientRecord> for ClientDto {
    fn from(c: VpnClientRecord) -> Self {
        Self {
            id: c.id,
            server_id: c.server_id,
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
    qr_data_url: String,
}

#[derive(Serialize)]
struct ClientLinksResponse {
    server_name: String,
    client_name: String,
    links: Vec<ClientLinkDto>,
}

pub fn build_router(state: Arc<ApiState>, web_dist_dir: PathBuf) -> Router {
    let init_data_header = HeaderName::from_static(INIT_DATA_HEADER);
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::GET, Method::POST, Method::PUT, Method::DELETE])
        .allow_headers([ACCEPT, CONTENT_TYPE, init_data_header]);

    let index_file = web_dist_dir.join("index.html");
    let static_service = ServeDir::new(web_dist_dir).not_found_service(ServeFile::new(index_file));

    Router::new()
        .route("/api/health", get(health))
        .route("/api/bootstrap", get(bootstrap))
        .route("/api/ui-state", put(update_ui_state))
        .route("/api/servers", get(list_servers).post(create_server))
        .route("/api/servers/{id}", delete(delete_server))
        .route("/api/servers/{id}/summary", get(server_summary))
        .route("/api/servers/{id}/ports", get(server_ports))
        .route("/api/servers/{id}/restart", post(restart_server))
        .route("/api/servers/{id}/protocols", get(list_protocols))
        .route(
            "/api/servers/{id}/protocols/{kind}/toggle",
            post(toggle_protocol),
        )
        .route(
            "/api/servers/{id}/clients",
            get(list_clients).post(create_client),
        )
        .route("/api/servers/{id}/clients/{cid}", delete(delete_client))
        .route(
            "/api/servers/{id}/clients/{cid}/links",
            get(get_client_links),
        )
        .fallback_service(static_service)
        .layer(cors)
        .with_state(state)
}

pub async fn serve(
    bind_addr: &str,
    core: AppCore,
    bot_token: String,
    admin_id: i64,
    web_dist_dir: PathBuf,
) -> Result<(), std::io::Error> {
    let state = Arc::new(ApiState {
        core,
        bot_token,
        admin_id,
    });
    let router = build_router(state, web_dist_dir);
    let listener = TcpListener::bind(bind_addr).await?;
    tracing::info!(bind = %bind_addr, "HTTP-сервер Mini App запущен");
    axum::serve(listener, router).await
}

async fn health() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "status": "ok" }))
}

async fn bootstrap(
    AdminAuth(user): AdminAuth,
    State(state): State<Arc<ApiState>>,
) -> Result<Json<BootstrapResponse>, ApiError> {
    let servers = state
        .core
        .list_servers()
        .await?
        .into_iter()
        .map(ServerDto::from)
        .collect();
    let ui_state = state
        .core
        .get_ui_state(user.id)
        .await?
        .map(UiStateDto::from)
        .unwrap_or(UiStateDto {
            active_server_id: None,
            active_screen: "dashboard".to_string(),
        });

    Ok(Json(BootstrapResponse {
        user: UserDto {
            id: user.id,
            first_name: user.first_name,
            username: user.username,
        },
        ui_state,
        servers,
    }))
}

async fn update_ui_state(
    AdminAuth(user): AdminAuth,
    State(state): State<Arc<ApiState>>,
    Json(payload): Json<UpdateUiStateRequest>,
) -> Result<StatusCode, ApiError> {
    state
        .core
        .set_ui_state(user.id, payload.active_server_id, &payload.active_screen)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn list_servers(
    _auth: AdminAuth,
    State(state): State<Arc<ApiState>>,
) -> Result<Json<Vec<ServerDto>>, ApiError> {
    let servers = state
        .core
        .list_servers()
        .await?
        .into_iter()
        .map(ServerDto::from)
        .collect();
    Ok(Json(servers))
}

async fn create_server(
    AdminAuth(user): AdminAuth,
    State(state): State<Arc<ApiState>>,
    Json(payload): Json<CreateServerRequest>,
) -> Result<(StatusCode, Json<ServerDto>), ApiError> {
    let port = payload.port.unwrap_or(22);
    if port == 0 {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "порт SSH должен быть от 1 до 65535",
        ));
    }
    let username = payload
        .username
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("root");

    let server = state
        .core
        .add_server_with_password(
            &payload.name,
            &payload.host,
            port,
            username,
            &payload.password,
        )
        .await?;
    let _ = state
        .core
        .set_ui_state(user.id, Some(server.id), "dashboard")
        .await;
    Ok((StatusCode::CREATED, Json(ServerDto::from(server))))
}

async fn delete_server(
    AdminAuth(user): AdminAuth,
    State(state): State<Arc<ApiState>>,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    let deleted = state.core.delete_server(id).await?;
    if !deleted {
        return Err(ApiError::new(StatusCode::NOT_FOUND, "сервер не найден"));
    }
    let _ = state.core.set_ui_state(user.id, None, "dashboard").await;
    Ok(StatusCode::NO_CONTENT)
}

async fn server_summary(
    _auth: AdminAuth,
    State(state): State<Arc<ApiState>>,
    Path(id): Path<i64>,
) -> Result<Json<SummaryResponse>, ApiError> {
    let summary = state.core.collect_server_summary(id).await?;
    let m = summary.metrics;
    let ram_pct = m
        .ram_used_mb
        .saturating_mul(100)
        .checked_div(m.ram_total_mb)
        .unwrap_or(0);

    Ok(Json(SummaryResponse {
        server: ServerDto::from(summary.server),
        hostname: m.hostname,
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
        active_protocols: summary.active_protocols,
        clients_count: summary.clients_count,
    }))
}

async fn server_ports(
    _auth: AdminAuth,
    State(state): State<Arc<ApiState>>,
    Path(id): Path<i64>,
) -> Result<Json<PortsResponse>, ApiError> {
    let (_server, ports, protocols) = state.core.check_server_ports(id).await?;
    let checks = protocols
        .into_iter()
        .filter(|p| p.enabled)
        .map(|proto| {
            let listening = ports.iter().any(|item| {
                item.port == proto.port && item.protocol.starts_with(proto.kind.transport_proto())
            });
            ProtocolPortCheckDto {
                id: proto.kind.as_str().to_string(),
                title: proto.kind.title().to_string(),
                transport: proto.kind.transport_proto().to_uppercase(),
                port: proto.port,
                listening,
            }
        })
        .collect();

    Ok(Json(PortsResponse {
        checks,
        ports: ports.into_iter().map(PortItemDto::from).collect(),
    }))
}

async fn restart_server(
    _auth: AdminAuth,
    State(state): State<Arc<ApiState>>,
    Path(id): Path<i64>,
) -> Result<Json<RestartResponse>, ApiError> {
    let status = state.core.restart_server_xray(id).await?;
    Ok(Json(RestartResponse {
        status: status.label(),
    }))
}

async fn list_protocols(
    _auth: AdminAuth,
    State(state): State<Arc<ApiState>>,
    Path(id): Path<i64>,
) -> Result<Json<Vec<ProtocolDto>>, ApiError> {
    let _ = state.core.get_server(id).await?;
    let protocols = state
        .core
        .list_server_protocols(id)
        .await?
        .into_iter()
        .map(ProtocolDto::from)
        .collect();
    Ok(Json(protocols))
}

async fn toggle_protocol(
    _auth: AdminAuth,
    State(state): State<Arc<ApiState>>,
    Path((id, kind_raw)): Path<(i64, String)>,
) -> Result<Json<ToggleProtocolResponse>, ApiError> {
    let kind = ProtocolKind::parse(&kind_raw)
        .ok_or_else(|| ApiError::new(StatusCode::BAD_REQUEST, "неизвестный тип протокола"))?;
    let enabled = state.core.toggle_protocol(id, kind).await?;
    let protocols = state
        .core
        .list_server_protocols(id)
        .await?
        .into_iter()
        .map(ProtocolDto::from)
        .collect();
    Ok(Json(ToggleProtocolResponse { enabled, protocols }))
}

async fn list_clients(
    _auth: AdminAuth,
    State(state): State<Arc<ApiState>>,
    Path(id): Path<i64>,
) -> Result<Json<Vec<ClientDto>>, ApiError> {
    let _ = state.core.get_server(id).await?;
    let clients = state
        .core
        .list_clients(id)
        .await?
        .into_iter()
        .map(ClientDto::from)
        .collect();
    Ok(Json(clients))
}

async fn create_client(
    _auth: AdminAuth,
    State(state): State<Arc<ApiState>>,
    Path(id): Path<i64>,
    Json(payload): Json<CreateClientRequest>,
) -> Result<(StatusCode, Json<ClientDto>), ApiError> {
    let client = state.core.create_client(id, &payload.name).await?;
    Ok((StatusCode::CREATED, Json(ClientDto::from(client))))
}

async fn delete_client(
    _auth: AdminAuth,
    State(state): State<Arc<ApiState>>,
    Path((id, cid)): Path<(i64, i64)>,
) -> Result<StatusCode, ApiError> {
    let deleted = state.core.delete_client(id, cid).await?;
    if !deleted {
        return Err(ApiError::new(StatusCode::NOT_FOUND, "клиент не найден"));
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn get_client_links(
    _auth: AdminAuth,
    State(state): State<Arc<ApiState>>,
    Path((id, cid)): Path<(i64, i64)>,
) -> Result<Json<ClientLinksResponse>, ApiError> {
    let (server, client, links) = state.core.build_links_for_client(id, cid).await?;
    let mut dto_links = Vec::with_capacity(links.len());

    for link in links {
        let png = render_qr_png(&link.uri)
            .map_err(|err| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()))?;
        let qr_data_url = format!("data:image/png;base64,{}", STANDARD.encode(png));
        dto_links.push(ClientLinkDto {
            protocol: link.protocol.as_str().to_string(),
            title: link.protocol.title().to_string(),
            label: link.label,
            uri: link.uri,
            qr_data_url,
        });
    }

    Ok(Json(ClientLinksResponse {
        server_name: server.name,
        client_name: client.name,
        links: dto_links,
    }))
}

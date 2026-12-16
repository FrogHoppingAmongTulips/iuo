pub mod links;
pub mod monitor;
pub mod xray;

use crate::core::links::{ClientLink, build_client_links};
use crate::core::monitor::{
    ListeningPort, MonitorError, ServerMetrics, ServiceStatus, collect_metrics,
    find_port_conflicts, list_listening_ports, restart_xray,
};
use crate::core::xray::{
    ActiveProtocolConfig, DEFAULT_HY2_SNI, DEFAULT_REALITY_SNI, HY2_CERT_PATH, HY2_KEY_PATH,
    ProtocolKind, ProtocolSettings, XrayError, apply_xray_config, build_xray_config_json,
    ensure_xray_installed, generate_random_hex, generate_reality_keypair, generate_self_signed_tls,
};
use crate::crypto::{Crypto, CryptoError};
use crate::db::{
    Database, DbError, NewServer, ServerProtocolRecord, ServerRecord, UiStateRecord,
    UpsertProtocol, VpnClientRecord,
};
use crate::ssh::{DEFAULT_CONNECT_TIMEOUT, RemoteExecutor, SshError, SshSession, SshTarget};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error)]
pub enum CoreError {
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
    #[error("сервер не найден")]
    ServerNotFound,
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

#[derive(Debug, Clone)]
pub struct ProtocolStatusView {
    pub kind: ProtocolKind,
    pub enabled: bool,
    pub port: u16,
}

#[derive(Debug, Clone)]
pub struct ServerSummary {
    pub server: ServerRecord,
    pub metrics: ServerMetrics,
    pub active_protocols: usize,
    pub clients_count: usize,
}

#[derive(Debug, Clone)]
pub struct InlineClientEntry {
    pub server: ServerRecord,
    pub client: VpnClientRecord,
    pub links: Vec<ClientLink>,
}

#[derive(Clone)]
pub struct AppCore {
    db: Database,
    crypto: Crypto,
}

impl AppCore {
    pub fn new(db: Database, crypto: Crypto) -> Self {
        Self { db, crypto }
    }

    pub async fn add_server_with_password(
        &self,
        name: &str,
        host: &str,
        port: u16,
        username: &str,
        password: &str,
    ) -> Result<ServerRecord, CoreError> {
        let name = name.trim();
        let host = host.trim();
        let username = username.trim();
        if name.is_empty() || host.is_empty() || username.is_empty() || password.is_empty() {
            return Err(CoreError::Validation(
                "заполните имя сервера, адрес, пользователя и пароль".into(),
            ));
        }

        let target = SshTarget {
            host: host.to_string(),
            port,
            username: username.to_string(),
            expected_fingerprint: None,
        };

        let keypair = Crypto::generate_ed25519_keypair("vps-vpn-bot")?;
        let session =
            SshSession::connect_with_password(&target, password, DEFAULT_CONNECT_TIMEOUT).await?;
        let fingerprint = session.host_fingerprint().to_string();
        session.install_public_key(&keypair.public_openssh).await?;
        let _ = session.close().await;

        let verify_target = SshTarget {
            host: host.to_string(),
            port,
            username: username.to_string(),
            expected_fingerprint: Some(fingerprint.clone()),
        };
        let verified = SshSession::connect_with_private_key(
            &verify_target,
            &keypair.private_openssh,
            DEFAULT_CONNECT_TIMEOUT,
        )
        .await?;
        let _ = verified.close().await;

        let encrypted_private_key = self.crypto.encrypt(&keypair.private_openssh)?;
        let record = self
            .db
            .create_server(NewServer {
                name: name.to_string(),
                host: host.to_string(),
                port: i64::from(port),
                username: username.to_string(),
                encrypted_private_key,
                public_key: keypair.public_openssh,
                host_fingerprint: Some(fingerprint),
            })
            .await?;
        Ok(record)
    }

    pub async fn list_servers(&self) -> Result<Vec<ServerRecord>, CoreError> {
        Ok(self.db.list_servers().await?)
    }

    pub async fn get_server(&self, server_id: i64) -> Result<ServerRecord, CoreError> {
        self.db
            .get_server(server_id)
            .await?
            .ok_or(CoreError::ServerNotFound)
    }

    pub async fn delete_server(&self, server_id: i64) -> Result<bool, CoreError> {
        Ok(self.db.delete_server(server_id).await?)
    }

    pub async fn get_ui_state(&self, telegram_id: i64) -> Result<Option<UiStateRecord>, CoreError> {
        Ok(self.db.get_ui_state(telegram_id).await?)
    }

    pub async fn set_ui_state(
        &self,
        telegram_id: i64,
        active_server_id: Option<i64>,
        active_screen: &str,
    ) -> Result<(), CoreError> {
        self.db
            .set_ui_state(telegram_id, active_server_id, active_screen)
            .await?;
        Ok(())
    }

    pub async fn list_server_protocols(
        &self,
        server_id: i64,
    ) -> Result<Vec<ProtocolStatusView>, CoreError> {
        let records = self.db.list_protocols(server_id).await?;
        let views = ProtocolKind::ALL
            .into_iter()
            .map(|kind| {
                if let Some(rec) = records.iter().find(|r| r.protocol == kind.as_str()) {
                    ProtocolStatusView {
                        kind,
                        enabled: rec.enabled != 0,
                        port: rec.port as u16,
                    }
                } else {
                    ProtocolStatusView {
                        kind,
                        enabled: false,
                        port: kind.default_port(),
                    }
                }
            })
            .collect();
        Ok(views)
    }

    pub async fn collect_server_summary(&self, server_id: i64) -> Result<ServerSummary, CoreError> {
        let server = self.get_server(server_id).await?;
        let session = self.connect_server(&server).await?;
        let metrics = collect_metrics(&session).await?;
        let _ = session.close().await;

        let active_protocols = self
            .db
            .list_protocols(server_id)
            .await?
            .into_iter()
            .filter(|p| p.enabled != 0)
            .count();
        let clients_count = self.db.list_clients(server_id).await?.len();

        Ok(ServerSummary {
            server,
            metrics,
            active_protocols,
            clients_count,
        })
    }

    pub async fn check_server_ports(
        &self,
        server_id: i64,
    ) -> Result<(ServerRecord, Vec<ListeningPort>, Vec<ProtocolStatusView>), CoreError> {
        let server = self.get_server(server_id).await?;
        let session = self.connect_server(&server).await?;
        let ports = list_listening_ports(&session).await?;
        let _ = session.close().await;
        let protocols = self.list_server_protocols(server_id).await?;
        Ok((server, ports, protocols))
    }

    pub async fn restart_server_xray(&self, server_id: i64) -> Result<ServiceStatus, CoreError> {
        let server = self.get_server(server_id).await?;
        let session = self.connect_server(&server).await?;
        let status = restart_xray(&session).await?;
        let _ = session.close().await;
        Ok(status)
    }

    pub async fn toggle_protocol(
        &self,
        server_id: i64,
        kind: ProtocolKind,
    ) -> Result<bool, CoreError> {
        let server = self.get_server(server_id).await?;
        let existing = self.db.get_protocol(server_id, kind.as_str()).await?;
        let enable_now = existing.as_ref().map(|r| r.enabled == 0).unwrap_or(true);

        let session = self.connect_server(&server).await?;

        let (port, encrypted_settings) = if enable_now {
            ensure_xray_installed(&session, kind == ProtocolKind::Hysteria2).await?;
            let port = existing
                .as_ref()
                .map(|r| r.port as u16)
                .unwrap_or_else(|| kind.default_port());

            let listening = list_listening_ports(&session).await?;
            for conflict in find_port_conflicts(&listening, port, kind.transport_proto()) {
                if conflict.process != "xray" {
                    let _ = session.close().await;
                    return Err(CoreError::PortInUse {
                        port,
                        proto: kind.transport_proto().to_string(),
                        process: conflict.process.clone(),
                    });
                }
            }

            let settings = match existing.as_ref() {
                Some(rec) => self.decrypt_protocol_settings(rec)?,
                None => self.provision_protocol_settings(&session, kind).await?,
            };
            let json_settings = serde_json::to_string(&settings).map_err(XrayError::from)?;
            (port, self.crypto.encrypt(&json_settings)?)
        } else {
            let rec = existing.ok_or_else(|| CoreError::Validation("протокол не найден".into()))?;
            (rec.port as u16, rec.encrypted_settings)
        };

        let mut desired_records = self.db.list_protocols(server_id).await?;
        desired_records.retain(|r| r.protocol != kind.as_str());
        if enable_now {
            desired_records.push(ServerProtocolRecord {
                id: 0,
                server_id,
                protocol: kind.as_str().to_string(),
                enabled: 1,
                port: i64::from(port),
                encrypted_settings: encrypted_settings.clone(),
                created_at: 0,
                updated_at: 0,
            });
        }

        let active_configs = self.build_active_configs(&desired_records)?;
        let clients = self.db.list_clients(server_id).await?;
        let config_json = build_xray_config_json(&active_configs, &clients)?;
        apply_xray_config(&session, &config_json, !active_configs.is_empty()).await?;
        let _ = session.close().await;

        self.db
            .upsert_protocol(UpsertProtocol {
                server_id,
                protocol: kind.as_str().to_string(),
                enabled: enable_now,
                port: i64::from(port),
                encrypted_settings,
            })
            .await?;

        Ok(enable_now)
    }

    pub async fn create_client(
        &self,
        server_id: i64,
        raw_name: &str,
    ) -> Result<VpnClientRecord, CoreError> {
        let name = raw_name.trim();
        if name.is_empty() || name.len() > 48 {
            return Err(CoreError::Validation(
                "имя клиента должно быть от 1 до 48 символов".into(),
            ));
        }

        let server = self.get_server(server_id).await?;
        let uuid = Uuid::new_v4().to_string();
        let hy2_password = generate_random_hex(12);
        let client = self
            .db
            .create_client(server_id, name, &uuid, &hy2_password)
            .await?;

        if let Err(err) = self.sync_server_xray(&server).await {
            let _ = self.db.delete_client(client.id).await;
            return Err(err);
        }

        Ok(client)
    }

    pub async fn delete_client(&self, server_id: i64, client_id: i64) -> Result<bool, CoreError> {
        let server = self.get_server(server_id).await?;
        let deleted = self.db.delete_client(client_id).await?;
        if deleted {
            self.sync_server_xray(&server).await?;
        }
        Ok(deleted)
    }

    pub async fn list_clients(&self, server_id: i64) -> Result<Vec<VpnClientRecord>, CoreError> {
        Ok(self.db.list_clients(server_id).await?)
    }

    pub async fn get_client(&self, client_id: i64) -> Result<VpnClientRecord, CoreError> {
        self.db
            .get_client(client_id)
            .await?
            .ok_or(CoreError::ClientNotFound)
    }

    pub async fn build_links_for_client(
        &self,
        server_id: i64,
        client_id: i64,
    ) -> Result<(ServerRecord, VpnClientRecord, Vec<ClientLink>), CoreError> {
        let server = self.get_server(server_id).await?;
        let client = self.get_client(client_id).await?;
        let records = self.db.list_protocols(server_id).await?;
        let active = self.build_active_configs(&records)?;
        let links = build_client_links(&server.name, &server.host, &client, &active);
        Ok((server, client, links))
    }

    pub async fn search_inline_clients(
        &self,
        query: &str,
    ) -> Result<Vec<InlineClientEntry>, CoreError> {
        let needle = query.trim().to_lowercase();
        let servers = self.db.list_servers().await?;
        let clients = self.db.list_all_clients().await?;
        let mut results = Vec::new();

        for client in clients {
            let Some(server) = servers.iter().find(|s| s.id == client.server_id) else {
                continue;
            };
            if !needle.is_empty()
                && !client.name.to_lowercase().contains(&needle)
                && !server.name.to_lowercase().contains(&needle)
            {
                continue;
            }
            let records = self.db.list_protocols(server.id).await?;
            let active = self.build_active_configs(&records)?;
            if active.is_empty() {
                continue;
            }
            let links = build_client_links(&server.name, &server.host, &client, &active);
            results.push(InlineClientEntry {
                server: server.clone(),
                client,
                links,
            });
            if results.len() >= 25 {
                break;
            }
        }

        Ok(results)
    }

    async fn sync_server_xray(&self, server: &ServerRecord) -> Result<(), CoreError> {
        let records = self.db.list_protocols(server.id).await?;
        let active = self.build_active_configs(&records)?;
        if active.is_empty() {
            return Ok(());
        }
        let clients = self.db.list_clients(server.id).await?;
        let config_json = build_xray_config_json(&active, &clients)?;
        let session = self.connect_server(server).await?;
        let result = apply_xray_config(&session, &config_json, true).await;
        let _ = session.close().await;
        result?;
        Ok(())
    }

    async fn connect_server(&self, server: &ServerRecord) -> Result<SshSession, CoreError> {
        let private_key = self.crypto.decrypt(&server.encrypted_private_key)?;
        let target = SshTarget {
            host: server.host.clone(),
            port: server.port as u16,
            username: server.username.clone(),
            expected_fingerprint: server.host_fingerprint.clone(),
        };
        let session =
            SshSession::connect_with_private_key(&target, &private_key, DEFAULT_CONNECT_TIMEOUT)
                .await?;
        if server.host_fingerprint.is_none() && !session.host_fingerprint().is_empty() {
            self.db
                .update_server_fingerprint(server.id, session.host_fingerprint())
                .await?;
        }
        Ok(session)
    }

    async fn provision_protocol_settings<E: RemoteExecutor>(
        &self,
        executor: &E,
        kind: ProtocolKind,
    ) -> Result<ProtocolSettings, CoreError> {
        match kind {
            ProtocolKind::VlessVision => {
                let keys = generate_reality_keypair(executor).await?;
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
                let keys = generate_reality_keypair(executor).await?;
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
                executor
                    .write_file_atomic(HY2_CERT_PATH, tls.cert_pem.as_bytes(), "644")
                    .await?;
                executor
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
        &self,
        records: &[ServerProtocolRecord],
    ) -> Result<Vec<ActiveProtocolConfig>, CoreError> {
        let mut active = Vec::new();
        for rec in records {
            if rec.enabled == 0 {
                continue;
            }
            let Some(kind) = ProtocolKind::parse(&rec.protocol) else {
                continue;
            };
            let settings = self.decrypt_protocol_settings(rec)?;
            active.push(ActiveProtocolConfig {
                kind,
                port: rec.port as u16,
                settings,
            });
        }
        Ok(active)
    }

    fn decrypt_protocol_settings(
        &self,
        rec: &ServerProtocolRecord,
    ) -> Result<ProtocolSettings, CoreError> {
        let plaintext = self.crypto.decrypt(&rec.encrypted_settings)?;
        let settings = serde_json::from_str(&plaintext).map_err(XrayError::from)?;
        Ok(settings)
    }
}

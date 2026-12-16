pub mod links;
pub mod monitor;
pub mod singbox;
pub mod vpn;
pub mod wireguard;
pub mod xray;

use crate::core::links::{ClientLink, WireGuardClientData, build_client_links};
use crate::core::monitor::{
    ListeningPort, MonitorError, ServerMetrics, ServiceStatus, collect_metrics,
    find_port_conflicts, format_bytes, list_listening_ports, restart_xray,
};
use crate::core::singbox::SplitMode;
use crate::core::vpn::SplitTunnelSettings;
use crate::core::wireguard::{
    WgPeerConfig, WireGuardError, allocate_client_ip, apply_wireguard_config,
    build_wg_server_config, ensure_wireguard_installed, generate_wg_keypair, query_wg_peer_stats,
    remove_wireguard,
};
use crate::core::xray::{
    ActiveProtocolConfig, DEFAULT_HY2_SNI, DEFAULT_REALITY_SNI, DEFAULT_TROJAN_SNI, HY2_CERT_PATH,
    HY2_KEY_PATH, ProtocolKind, ProtocolSettings, SS2022_METHOD, TROJAN_CERT_PATH, TROJAN_KEY_PATH,
    VLESS_WS_CERT_PATH, VLESS_WS_KEY_PATH, VMESS_CERT_PATH, VMESS_KEY_PATH, XrayError,
    apply_xray_config, build_xray_config_json, ensure_xray_installed, generate_random_base64,
    generate_random_hex, generate_reality_keypair, generate_self_signed_tls,
    query_xray_client_stats, remove_tls_certs, set_tls_key_permissions, uninstall_xray_completely,
};
use crate::infra::crypto::{Crypto, CryptoError};
use crate::infra::db::{
    AppSettingsRecord, Database, DbError, NewServer, ServerProtocolRecord, ServerRecord,
    SplitTunnelConfigRecord, SplitTunnelRuleRecord, UiStateRecord, UpsertProtocol, VpnClientRecord,
};
use crate::infra::ssh::{DEFAULT_CONNECT_TIMEOUT, RemoteExecutor, SshError, SshSession, SshTarget};
use serde::Serialize;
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
    #[error("{0}")]
    WireGuard(#[from] WireGuardError),
    #[error("Server not found")]
    ServerNotFound,
    #[error("Client not found")]
    ClientNotFound,
    #[error("{0}")]
    Validation(String),
    #[error("Port {port}/{proto} is already used by {process}")]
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

#[derive(Debug, Clone, Serialize)]
pub struct ClientStatView {
    pub client_id: i64,
    pub uplink_bytes: i64,
    pub downlink_bytes: i64,
    pub total_bytes: i64,
    pub uplink_label: String,
    pub downlink_label: String,
    pub total_label: String,
    pub last_seen_at: Option<i64>,
    pub created_at: i64,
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
                "Please fill in name, host, username, and password".into(),
            ));
        }

        let target = SshTarget {
            host: host.to_string(),
            port,
            username: username.to_string(),
            expected_fingerprint: None,
        };

        let keypair = Crypto::generate_ed25519_keypair("iuo")?;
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

    pub async fn wipe_and_delete_server(&self, server_id: i64) -> Result<(), CoreError> {
        let server = self.get_server(server_id).await?;
        let session = self.connect_server(&server).await?;
        let _ = remove_wireguard(&session).await;
        let wipe_res = uninstall_xray_completely(&session).await;
        if let Err(err) = wipe_res {
            let _ = session.close().await;
            return Err(err.into());
        }
        let key_res = session.remove_public_key(&server.public_key).await;
        let _ = session.close().await;
        key_res?;
        self.db.delete_server(server_id).await?;
        Ok(())
    }

    pub async fn get_ui_state(&self) -> Result<Option<UiStateRecord>, CoreError> {
        Ok(self.db.get_ui_state().await?)
    }

    pub async fn set_ui_state(
        &self,
        active_server_id: Option<i64>,
        active_screen: &str,
    ) -> Result<(), CoreError> {
        self.db
            .set_ui_state(active_server_id, active_screen)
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
        let existing = self.db.get_protocol(server_id, kind.as_str()).await?;
        let enable_now = existing.as_ref().map(|r| r.enabled == 0).unwrap_or(true);
        if enable_now {
            self.install_protocol(server_id, kind).await?;
            Ok(true)
        } else {
            self.remove_protocol(server_id, kind).await?;
            Ok(false)
        }
    }

    pub async fn install_protocol(
        &self,
        server_id: i64,
        kind: ProtocolKind,
    ) -> Result<u16, CoreError> {
        let server = self.get_server(server_id).await?;
        let existing = self.db.get_protocol(server_id, kind.as_str()).await?;
        let existing_records = self.db.list_protocols(server_id).await?;
        let session = self.connect_server(&server).await?;

        if kind == ProtocolKind::WireGuard {
            ensure_wireguard_installed(&session).await?;
            let listening = list_listening_ports(&session).await?;
            let preferred = existing.as_ref().map(|r| r.port as u16);
            let port = match select_available_port(kind, preferred, &listening, &existing_records) {
                Ok(port) => port,
                Err(err) => {
                    let _ = session.close().await;
                    return Err(err);
                }
            };
            let settings = match existing.as_ref() {
                Some(rec) => self.decrypt_protocol_settings(rec)?,
                None => {
                    let kp = generate_wg_keypair(&session).await?;
                    ProtocolSettings::WireGuard {
                        server_private_key: kp.private_key,
                        server_public_key: kp.public_key,
                    }
                }
            };
            let ProtocolSettings::WireGuard {
                ref server_private_key,
                ..
            } = settings
            else {
                let _ = session.close().await;
                return Err(CoreError::Validation("Invalid WireGuard settings".into()));
            };

            let clients = self.db.list_clients(server_id).await?;
            let peers = self
                .ensure_wg_keys_for_clients(&session, server_id, &clients)
                .await?;
            let wg_conf = build_wg_server_config(server_private_key, port, &peers);
            let apply_res = apply_wireguard_config(&session, &wg_conf).await;
            let _ = session.close().await;
            apply_res?;

            let json_settings = serde_json::to_string(&settings).map_err(XrayError::from)?;
            let encrypted_settings = self.crypto.encrypt(&json_settings)?;
            self.db
                .upsert_protocol(UpsertProtocol {
                    server_id,
                    protocol: kind.as_str().to_string(),
                    enabled: true,
                    port: i64::from(port),
                    encrypted_settings,
                })
                .await?;
            return Ok(port);
        }

        ensure_xray_installed(&session, kind == ProtocolKind::Hysteria2).await?;
        let listening = list_listening_ports(&session).await?;
        let preferred = existing.as_ref().map(|r| r.port as u16);
        let port = match select_available_port(kind, preferred, &listening, &existing_records) {
            Ok(port) => port,
            Err(err) => {
                let _ = session.close().await;
                return Err(err);
            }
        };

        let settings = match existing.as_ref() {
            Some(rec) => {
                let decoded = self.decrypt_protocol_settings(rec)?;
                match kind {
                    ProtocolKind::Hysteria2 => {
                        let _ =
                            set_tls_key_permissions(&session, HY2_CERT_PATH, HY2_KEY_PATH).await;
                    }
                    ProtocolKind::Trojan => {
                        let _ =
                            set_tls_key_permissions(&session, TROJAN_CERT_PATH, TROJAN_KEY_PATH)
                                .await;
                    }
                    ProtocolKind::VlessWs => {
                        let _ = set_tls_key_permissions(
                            &session,
                            VLESS_WS_CERT_PATH,
                            VLESS_WS_KEY_PATH,
                        )
                        .await;
                    }
                    ProtocolKind::VmessTls => {
                        let _ = set_tls_key_permissions(&session, VMESS_CERT_PATH, VMESS_KEY_PATH)
                            .await;
                    }
                    _ => {}
                }
                decoded
            }
            None => self.provision_protocol_settings(&session, kind).await?,
        };
        let json_settings = serde_json::to_string(&settings).map_err(XrayError::from)?;
        let encrypted_settings = self.crypto.encrypt(&json_settings)?;

        let mut desired_records = existing_records;
        desired_records.retain(|r| r.protocol != kind.as_str());
        desired_records.push(ServerProtocolRecord {
            protocol: kind.as_str().to_string(),
            enabled: 1,
            port: i64::from(port),
            encrypted_settings: encrypted_settings.clone(),
        });

        let active_xray: Vec<ActiveProtocolConfig> = self
            .build_active_configs(&desired_records)?
            .into_iter()
            .filter(|cfg| cfg.kind.is_xray())
            .collect();
        let clients = self.db.list_clients(server_id).await?;
        let config_json = build_xray_config_json(&active_xray, &clients)?;
        let apply_res = apply_xray_config(&session, &config_json, true).await;
        let _ = session.close().await;
        apply_res?;

        self.db
            .upsert_protocol(UpsertProtocol {
                server_id,
                protocol: kind.as_str().to_string(),
                enabled: true,
                port: i64::from(port),
                encrypted_settings,
            })
            .await?;

        Ok(port)
    }

    pub async fn remove_protocol(
        &self,
        server_id: i64,
        kind: ProtocolKind,
    ) -> Result<(), CoreError> {
        let server = self.get_server(server_id).await?;
        let session = self.connect_server(&server).await?;

        if kind == ProtocolKind::WireGuard {
            let res = remove_wireguard(&session).await;
            let _ = session.close().await;
            res?;
            self.db.delete_protocol(server_id, kind.as_str()).await?;
            return Ok(());
        }

        let mut desired_records = self.db.list_protocols(server_id).await?;
        desired_records.retain(|r| r.protocol != kind.as_str());

        let active_xray: Vec<ActiveProtocolConfig> = self
            .build_active_configs(&desired_records)?
            .into_iter()
            .filter(|cfg| cfg.kind.is_xray())
            .collect();
        let clients = self.db.list_clients(server_id).await?;
        let config_json = build_xray_config_json(&active_xray, &clients)?;

        let apply_res = apply_xray_config(&session, &config_json, !active_xray.is_empty()).await;
        if apply_res.is_ok() {
            match kind {
                ProtocolKind::Hysteria2 => {
                    let _ = remove_tls_certs(&session, HY2_CERT_PATH, HY2_KEY_PATH).await;
                }
                ProtocolKind::Trojan => {
                    let _ = remove_tls_certs(&session, TROJAN_CERT_PATH, TROJAN_KEY_PATH).await;
                }
                ProtocolKind::VlessWs => {
                    let _ = remove_tls_certs(&session, VLESS_WS_CERT_PATH, VLESS_WS_KEY_PATH).await;
                }
                ProtocolKind::VmessTls => {
                    let _ = remove_tls_certs(&session, VMESS_CERT_PATH, VMESS_KEY_PATH).await;
                }
                _ => {}
            }
        }
        let _ = session.close().await;
        apply_res?;

        self.db.delete_protocol(server_id, kind.as_str()).await?;
        Ok(())
    }

    pub async fn create_client(
        &self,
        server_id: i64,
        raw_name: &str,
    ) -> Result<VpnClientRecord, CoreError> {
        let name = raw_name.trim();
        if name.is_empty() || name.len() > 48 {
            return Err(CoreError::Validation(
                "Client name must be between 1 and 48 characters".into(),
            ));
        }

        let server = self.get_server(server_id).await?;
        let uuid = Uuid::new_v4().to_string();
        let hy2_password = generate_random_hex(12);
        let client = self
            .db
            .create_client(server_id, name, &uuid, &hy2_password)
            .await?;

        if let Err(err) = self.sync_server_services(&server).await {
            let _ = self.db.delete_client(client.id).await;
            return Err(err);
        }

        Ok(client)
    }

    pub async fn delete_client(&self, server_id: i64, client_id: i64) -> Result<bool, CoreError> {
        let server = self.get_server(server_id).await?;
        let deleted = self.db.delete_client(client_id).await?;
        if deleted {
            self.sync_server_services(&server).await?;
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

    pub async fn fetch_server_client_stats(
        &self,
        server_id: i64,
    ) -> Result<Vec<ClientStatView>, CoreError> {
        let server = self.get_server(server_id).await?;
        let clients = self.db.list_clients(server_id).await?;
        if clients.is_empty() {
            return Ok(Vec::new());
        }

        let (xray_stats, wg_stats) = match self.connect_server(&server).await {
            Ok(session) => {
                let x = query_xray_client_stats(&session).await;
                let w = query_wg_peer_stats(&session).await;
                let _ = session.close().await;
                (x, w)
            }
            Err(_) => (Default::default(), Default::default()),
        };

        let wg_keys = self.db.list_client_wg_keys_for_server(server_id).await?;
        let mut out = Vec::with_capacity(clients.len());

        for client in clients {
            let x_traffic = xray_stats.get(&client.id).cloned().unwrap_or_default();
            let mut total_cur_up = x_traffic.uplink_bytes;
            let mut total_cur_down = x_traffic.downlink_bytes;
            let mut wg_seen: Option<i64> = None;

            if let Some(wg_rec) = wg_keys.iter().find(|k| k.client_id == client.id)
                && let Some(peer) = wg_stats.get(&wg_rec.public_key)
            {
                total_cur_up = total_cur_up.saturating_add(peer.rx_bytes);
                total_cur_down = total_cur_down.saturating_add(peer.tx_bytes);
                wg_seen = peer.latest_handshake;
            }

            let saved = self
                .db
                .record_client_traffic_snapshot(client.id, total_cur_up, total_cur_down, false)
                .await?;
            let last_seen = match (saved.last_seen_at, wg_seen) {
                (Some(a), Some(b)) => Some(a.max(b)),
                (Some(a), None) => Some(a),
                (None, Some(b)) => Some(b),
                (None, None) => None,
            };
            let total_bytes = saved.uplink_bytes.saturating_add(saved.downlink_bytes);
            out.push(ClientStatView {
                client_id: client.id,
                uplink_bytes: saved.uplink_bytes,
                downlink_bytes: saved.downlink_bytes,
                total_bytes,
                uplink_label: format_bytes(saved.uplink_bytes.max(0) as u64),
                downlink_label: format_bytes(saved.downlink_bytes.max(0) as u64),
                total_label: format_bytes(total_bytes.max(0) as u64),
                last_seen_at: last_seen,
                created_at: client.created_at,
            });
        }

        Ok(out)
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
        let wg_data = self.decrypt_client_wg_key(client.id).await?;
        let links = build_client_links(
            &server.name,
            &server.host,
            &client,
            &active,
            wg_data.as_ref(),
        );
        Ok((server, client, links))
    }

    pub async fn prepare_vpn_connection(
        &self,
        server_id: i64,
        preferred_protocol: Option<ProtocolKind>,
    ) -> Result<
        (
            ServerRecord,
            ActiveProtocolConfig,
            VpnClientRecord,
            Option<WireGuardClientData>,
        ),
        CoreError,
    > {
        let server = self.get_server(server_id).await?;
        let records = self.db.list_protocols(server_id).await?;
        let active = self.build_active_configs(&records)?;
        if active.is_empty() {
            return Err(CoreError::Validation(
                "Install at least one protocol on this server first".into(),
            ));
        }

        let selected = match preferred_protocol {
            Some(kind) => active
                .into_iter()
                .find(|cfg| cfg.kind == kind)
                .ok_or_else(|| {
                    CoreError::Validation(format!(
                        "{} is not installed on this server",
                        kind.title()
                    ))
                })?,
            None => active.into_iter().next().unwrap(),
        };

        let existing_clients = self.db.list_clients(server_id).await?;
        let client = match existing_clients
            .iter()
            .find(|c| c.name == "iuo-desktop")
            .or_else(|| existing_clients.first())
            .cloned()
        {
            Some(client) => client,
            None => self.create_client(server_id, "iuo-desktop").await?,
        };

        let wg_data = if selected.kind == ProtocolKind::WireGuard {
            self.decrypt_client_wg_key(client.id).await?
        } else {
            None
        };

        Ok((server, selected, client, wg_data))
    }

    pub async fn prepare_exit_hop(
        &self,
        exit_server_id: i64,
    ) -> Result<
        (
            ServerRecord,
            ActiveProtocolConfig,
            VpnClientRecord,
            Option<WireGuardClientData>,
        ),
        CoreError,
    > {
        const PRIORITY: [ProtocolKind; 9] = [
            ProtocolKind::VlessVision,
            ProtocolKind::VlessXhttp,
            ProtocolKind::VlessGrpc,
            ProtocolKind::VlessWs,
            ProtocolKind::Trojan,
            ProtocolKind::Shadowsocks2022,
            ProtocolKind::VmessTls,
            ProtocolKind::Hysteria2,
            ProtocolKind::WireGuard,
        ];
        let records = self.db.list_protocols(exit_server_id).await?;
        let active = self.build_active_configs(&records)?;
        let preferred = PRIORITY
            .iter()
            .copied()
            .find(|kind| active.iter().any(|cfg| cfg.kind == *kind));
        self.prepare_vpn_connection(exit_server_id, preferred).await
    }

    pub async fn get_split_tunnel_settings(&self) -> Result<SplitTunnelSettings, CoreError> {
        let cfg = self.db.get_split_tunnel_config().await?;
        let rules = self.db.list_split_tunnel_rules().await?;
        let mut domains = Vec::new();
        let mut apps = Vec::new();
        for rule in rules {
            if rule.kind == "app" {
                apps.push(rule.value);
            } else {
                domains.push(rule.value);
            }
        }
        Ok(SplitTunnelSettings {
            enabled: cfg.enabled != 0,
            mode: Some(SplitMode::parse(&cfg.mode)),
            use_tun: cfg.use_tun != 0,
            domains,
            apps,
        })
    }

    pub async fn get_split_tunnel_full(
        &self,
    ) -> Result<(SplitTunnelConfigRecord, Vec<SplitTunnelRuleRecord>), CoreError> {
        let cfg = self.db.get_split_tunnel_config().await?;
        let rules = self.db.list_split_tunnel_rules().await?;
        Ok((cfg, rules))
    }

    pub async fn set_split_tunnel_config(
        &self,
        enabled: bool,
        mode: &str,
        use_tun: bool,
    ) -> Result<SplitTunnelConfigRecord, CoreError> {
        Ok(self
            .db
            .set_split_tunnel_config(enabled, mode, use_tun)
            .await?)
    }

    pub async fn add_split_tunnel_rule(
        &self,
        kind: &str,
        value: &str,
        display_name: &str,
    ) -> Result<SplitTunnelRuleRecord, CoreError> {
        let norm_kind = if kind == "app" { "app" } else { "domain" };
        let clean_val = value.trim();
        let clean_name = display_name.trim();
        if clean_val.is_empty() {
            return Err(CoreError::Validation("Rule value cannot be empty".into()));
        }
        let label = if clean_name.is_empty() {
            clean_val
        } else {
            clean_name
        };
        Ok(self
            .db
            .add_split_tunnel_rule(norm_kind, clean_val, label)
            .await?)
    }

    pub async fn delete_split_tunnel_rule(&self, id: i64) -> Result<bool, CoreError> {
        Ok(self.db.delete_split_tunnel_rule(id).await?)
    }

    pub async fn get_app_settings(&self) -> Result<AppSettingsRecord, CoreError> {
        Ok(self.db.get_app_settings().await?)
    }

    pub async fn set_app_settings(
        &self,
        language: &str,
        mask_ips: bool,
    ) -> Result<AppSettingsRecord, CoreError> {
        Ok(self.db.set_app_settings(language, mask_ips).await?)
    }

    async fn sync_server_services(&self, server: &ServerRecord) -> Result<(), CoreError> {
        let records = self.db.list_protocols(server.id).await?;
        let active = self.build_active_configs(&records)?;
        if active.is_empty() {
            return Ok(());
        }

        let clients = self.db.list_clients(server.id).await?;
        let session = self.connect_server(server).await?;

        let active_xray: Vec<ActiveProtocolConfig> = active
            .iter()
            .filter(|c| c.kind.is_xray())
            .cloned()
            .collect();
        if !active_xray.is_empty() {
            let config_json = build_xray_config_json(&active_xray, &clients)?;
            if let Err(err) = apply_xray_config(&session, &config_json, true).await {
                let _ = session.close().await;
                return Err(err.into());
            }
        }

        if let Some(wg_cfg) = active.iter().find(|c| c.kind == ProtocolKind::WireGuard)
            && let ProtocolSettings::WireGuard {
                ref server_private_key,
                ..
            } = wg_cfg.settings
        {
            let peers = self
                .ensure_wg_keys_for_clients(&session, server.id, &clients)
                .await?;
            let wg_text = build_wg_server_config(server_private_key, wg_cfg.port, &peers);
            let res = apply_wireguard_config(&session, &wg_text).await;
            if let Err(err) = res {
                let _ = session.close().await;
                return Err(err.into());
            }
        }

        let _ = session.close().await;
        Ok(())
    }

    async fn ensure_wg_keys_for_clients<E: RemoteExecutor>(
        &self,
        executor: &E,
        server_id: i64,
        clients: &[VpnClientRecord],
    ) -> Result<Vec<WgPeerConfig>, CoreError> {
        let existing_keys = self.db.list_client_wg_keys_for_server(server_id).await?;
        let mut used_ips: Vec<String> =
            existing_keys.iter().map(|k| k.ip_address.clone()).collect();
        let mut peers = Vec::with_capacity(clients.len());

        for client in clients {
            if let Some(rec) = existing_keys.iter().find(|k| k.client_id == client.id) {
                peers.push(WgPeerConfig {
                    public_key: rec.public_key.clone(),
                    ip_address: rec.ip_address.clone(),
                });
            } else {
                let kp = generate_wg_keypair(executor).await?;
                let ip = allocate_client_ip(&used_ips);
                used_ips.push(ip.clone());
                let enc_priv = self.crypto.encrypt(&kp.private_key)?;
                self.db
                    .upsert_client_wg_key(client.id, &enc_priv, &kp.public_key, &ip)
                    .await?;
                peers.push(WgPeerConfig {
                    public_key: kp.public_key,
                    ip_address: ip,
                });
            }
        }

        Ok(peers)
    }

    async fn decrypt_client_wg_key(
        &self,
        client_id: i64,
    ) -> Result<Option<WireGuardClientData>, CoreError> {
        let Some(rec) = self.db.get_client_wg_key(client_id).await? else {
            return Ok(None);
        };
        let private_key = self.crypto.decrypt(&rec.encrypted_private_key)?;
        Ok(Some(WireGuardClientData {
            private_key,
            ip_address: rec.ip_address,
        }))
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
                    grpc_service_name: None,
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
                    grpc_service_name: None,
                })
            }
            ProtocolKind::VlessGrpc => {
                let keys = generate_reality_keypair(executor).await?;
                Ok(ProtocolSettings::VlessReality {
                    private_key: keys.private_key,
                    public_key: keys.public_key,
                    short_id: generate_random_hex(8),
                    sni: DEFAULT_REALITY_SNI.to_string(),
                    dest: format!("{DEFAULT_REALITY_SNI}:443"),
                    xhttp_path: None,
                    grpc_service_name: Some(format!("grpc_{}", generate_random_hex(5))),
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
                set_tls_key_permissions(executor, HY2_CERT_PATH, HY2_KEY_PATH).await?;
                Ok(ProtocolSettings::Hysteria2 {
                    sni: DEFAULT_HY2_SNI.to_string(),
                    cert_path: HY2_CERT_PATH.to_string(),
                    key_path: HY2_KEY_PATH.to_string(),
                    cert_sha256: tls.sha256_pin,
                })
            }
            ProtocolKind::Trojan => {
                let tls = generate_self_signed_tls(DEFAULT_TROJAN_SNI)?;
                executor
                    .write_file_atomic(TROJAN_CERT_PATH, tls.cert_pem.as_bytes(), "644")
                    .await?;
                executor
                    .write_file_atomic(TROJAN_KEY_PATH, tls.key_pem.as_bytes(), "600")
                    .await?;
                set_tls_key_permissions(executor, TROJAN_CERT_PATH, TROJAN_KEY_PATH).await?;
                Ok(ProtocolSettings::Trojan {
                    sni: DEFAULT_TROJAN_SNI.to_string(),
                    cert_path: TROJAN_CERT_PATH.to_string(),
                    key_path: TROJAN_KEY_PATH.to_string(),
                    cert_sha256: tls.sha256_pin,
                })
            }
            ProtocolKind::VlessWs => {
                let tls = generate_self_signed_tls(DEFAULT_TROJAN_SNI)?;
                executor
                    .write_file_atomic(VLESS_WS_CERT_PATH, tls.cert_pem.as_bytes(), "644")
                    .await?;
                executor
                    .write_file_atomic(VLESS_WS_KEY_PATH, tls.key_pem.as_bytes(), "600")
                    .await?;
                set_tls_key_permissions(executor, VLESS_WS_CERT_PATH, VLESS_WS_KEY_PATH).await?;
                Ok(ProtocolSettings::VlessWsTls {
                    sni: DEFAULT_TROJAN_SNI.to_string(),
                    ws_path: format!("/ws_{}", generate_random_hex(6)),
                    cert_path: VLESS_WS_CERT_PATH.to_string(),
                    key_path: VLESS_WS_KEY_PATH.to_string(),
                    cert_sha256: tls.sha256_pin,
                })
            }
            ProtocolKind::Shadowsocks2022 => Ok(ProtocolSettings::Shadowsocks2022 {
                method: SS2022_METHOD.to_string(),
                server_psk: generate_random_base64(32),
            }),
            ProtocolKind::VmessTls => {
                let tls = generate_self_signed_tls(DEFAULT_TROJAN_SNI)?;
                executor
                    .write_file_atomic(VMESS_CERT_PATH, tls.cert_pem.as_bytes(), "644")
                    .await?;
                executor
                    .write_file_atomic(VMESS_KEY_PATH, tls.key_pem.as_bytes(), "600")
                    .await?;
                set_tls_key_permissions(executor, VMESS_CERT_PATH, VMESS_KEY_PATH).await?;
                Ok(ProtocolSettings::VmessWsTls {
                    sni: DEFAULT_TROJAN_SNI.to_string(),
                    ws_path: format!("/vm_{}", generate_random_hex(6)),
                    cert_path: VMESS_CERT_PATH.to_string(),
                    key_path: VMESS_KEY_PATH.to_string(),
                    cert_sha256: tls.sha256_pin,
                })
            }
            ProtocolKind::WireGuard => {
                let kp = generate_wg_keypair(executor).await?;
                Ok(ProtocolSettings::WireGuard {
                    server_private_key: kp.private_key,
                    server_public_key: kp.public_key,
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

pub fn select_available_port(
    kind: ProtocolKind,
    preferred: Option<u16>,
    listening: &[ListeningPort],
    existing_records: &[ServerProtocolRecord],
) -> Result<u16, CoreError> {
    let mut candidates = Vec::new();
    if let Some(port) = preferred {
        candidates.push(port);
    }
    for &port in kind.candidate_ports() {
        if !candidates.contains(&port) {
            candidates.push(port);
        }
    }

    let proto = kind.transport_proto();
    let mut last_conflict: Option<(u16, String)> = None;

    for port in candidates {
        let used_by_other_protocol = existing_records.iter().any(|rec| {
            rec.enabled != 0
                && rec.protocol != kind.as_str()
                && rec.port as u16 == port
                && ProtocolKind::parse(&rec.protocol)
                    .map(|other| other.transport_proto() == proto)
                    .unwrap_or(false)
        });
        if used_by_other_protocol {
            continue;
        }

        let external_conflict = find_port_conflicts(listening, port, proto)
            .into_iter()
            .find(|c| c.process != "xray" && (kind != ProtocolKind::WireGuard || c.process != "—"));
        if let Some(conflict) = external_conflict {
            if last_conflict.is_none() {
                last_conflict = Some((port, conflict.process.clone()));
            }
            continue;
        }

        return Ok(port);
    }

    let (port, process) = last_conflict.unwrap_or((kind.default_port(), "unknown".to_string()));
    Err(CoreError::PortInUse {
        port,
        proto: proto.to_string(),
        process,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selects_fallback_udp_port_when_443_occupied_by_external_hysteria() {
        let listening = vec![ListeningPort {
            protocol: "udp".into(),
            address: "*".into(),
            port: 443,
            process: "hysteria".into(),
        }];
        let chosen = select_available_port(ProtocolKind::Hysteria2, None, &listening, &[]).unwrap();
        assert_eq!(chosen, 8443);
    }

    #[test]
    fn keeps_default_tcp_443_when_only_udp_443_is_occupied() {
        let listening = vec![ListeningPort {
            protocol: "udp".into(),
            address: "*".into(),
            port: 443,
            process: "hysteria".into(),
        }];
        let chosen =
            select_available_port(ProtocolKind::VlessVision, None, &listening, &[]).unwrap();
        assert_eq!(chosen, 443);
    }
}

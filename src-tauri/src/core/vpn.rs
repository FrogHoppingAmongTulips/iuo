use crate::core::links::WireGuardClientData;
use crate::core::singbox::{
    SplitMode, build_singbox_tun_config_json, ensure_local_singbox, normalize_domain_suffix,
    start_tun_elevated, stop_tun_elevated,
};
use crate::core::xray::{
    ActiveProtocolConfig, ProtocolKind, ProtocolSettings, derive_ss2022_client_psk,
};
use crate::infra::db::{ServerRecord, VpnClientRecord};
use crate::infra::sysproxy::{disable_system_proxy, enable_system_proxy};
use serde::Serialize;
use serde_json::{Value, json};
use std::fs;
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};
use thiserror::Error;
use tokio::net::TcpStream;
use tokio::process::{Child, Command};
use tokio::sync::Mutex;
use tokio::time::{sleep, timeout};
use zip::ZipArchive;

pub const LOCAL_PROXY_HOST: &str = "127.0.0.1";
pub const LOCAL_SOCKS_PORT: u16 = 10808;
pub const LOCAL_HTTP_PORT: u16 = 10809;

#[derive(Debug, Error)]
pub enum VpnError {
    #[error("Failed to download local Xray core: {0}")]
    Download(String),
    #[error("Failed to extract local Xray core: {0}")]
    Extract(String),
    #[error("Failed to validate client Xray config: {0}")]
    InvalidConfig(String),
    #[error("Failed to start local Xray core: {0}")]
    StartFailed(String),
    #[error("Failed to configure system proxy: {0}")]
    SysProxy(String),
    #[error("TUN error: {0}")]
    Tun(String),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON serialization error: {0}")]
    Serde(#[from] serde_json::Error),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RoutingMode {
    Global,
    Direct,
}

impl RoutingMode {
    pub fn parse(raw: &str) -> Self {
        match raw.trim().to_lowercase().as_str() {
            "direct" => Self::Direct,
            _ => Self::Global,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Global => "global",
            Self::Direct => "direct",
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct SplitTunnelSettings {
    pub enabled: bool,
    pub mode: Option<SplitMode>,
    pub use_tun: bool,
    pub domains: Vec<String>,
    pub apps: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct VpnHop<'a> {
    pub server_host: &'a str,
    pub protocol: &'a ActiveProtocolConfig,
    pub client: &'a VpnClientRecord,
    pub wg_client: Option<&'a WireGuardClientData>,
}

#[derive(Debug, Clone, Serialize)]
pub struct VpnStatus {
    pub connected: bool,
    pub tunnel_healthy: bool,
    pub tun_active: bool,
    pub server_id: Option<i64>,
    pub server_name: Option<String>,
    pub exit_server_id: Option<i64>,
    pub exit_server_name: Option<String>,
    pub protocol: Option<String>,
    pub protocol_title: Option<String>,
    pub routing_mode: String,
    pub local_http_port: u16,
    pub local_socks_port: u16,
    pub public_ip: Option<String>,
    pub latency_ms: Option<u64>,
}

impl Default for VpnStatus {
    fn default() -> Self {
        Self {
            connected: false,
            tunnel_healthy: false,
            tun_active: false,
            server_id: None,
            server_name: None,
            exit_server_id: None,
            exit_server_name: None,
            protocol: None,
            protocol_title: None,
            routing_mode: RoutingMode::Global.as_str().to_string(),
            local_http_port: LOCAL_HTTP_PORT,
            local_socks_port: LOCAL_SOCKS_PORT,
            public_ip: None,
            latency_ms: None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct NetworkProbe {
    pub healthy: bool,
    pub public_ip: Option<String>,
    pub latency_ms: Option<u64>,
}

struct VpnRuntime {
    child: Option<Child>,
    status: VpnStatus,
    tun_pid_path: Option<PathBuf>,
}

#[derive(Clone)]
pub struct VpnManager {
    data_dir: PathBuf,
    runtime: Arc<Mutex<VpnRuntime>>,
}

impl VpnManager {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            data_dir,
            runtime: Arc::new(Mutex::new(VpnRuntime {
                child: None,
                status: VpnStatus::default(),
                tun_pid_path: None,
            })),
        }
    }

    pub async fn status(&self) -> VpnStatus {
        let mut guard = self.runtime.lock().await;
        if let Some(child) = guard.child.as_mut()
            && matches!(child.try_wait(), Ok(Some(_)))
        {
            guard.child = None;
            let _ = disable_system_proxy();
            if let Some(pid_path) = guard.tun_pid_path.take() {
                stop_tun_elevated(&pid_path);
            }
            guard.status = VpnStatus {
                routing_mode: guard.status.routing_mode.clone(),
                ..VpnStatus::default()
            };
        }
        guard.status.clone()
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn connect(
        &self,
        server: &ServerRecord,
        protocol: &ActiveProtocolConfig,
        client: &VpnClientRecord,
        wg_client: Option<&WireGuardClientData>,
        exit_server: Option<(
            &ServerRecord,
            &ActiveProtocolConfig,
            &VpnClientRecord,
            Option<&WireGuardClientData>,
        )>,
        routing_mode: RoutingMode,
        split: &SplitTunnelSettings,
    ) -> Result<VpnStatus, VpnError> {
        self.disconnect().await?;

        let xray_bin = ensure_local_xray(&self.data_dir).await?;
        let runtime_dir = self.data_dir.join("runtime");
        fs::create_dir_all(&runtime_dir)?;
        let config_path = runtime_dir.join("client.json");

        let use_tun = routing_mode == RoutingMode::Global && split.enabled && split.use_tun;
        let xray_split = if use_tun {
            SplitTunnelSettings::default()
        } else {
            split.clone()
        };

        let entry_hop = VpnHop {
            server_host: &server.host,
            protocol,
            client,
            wg_client,
        };
        let exit_hop = exit_server.map(|(srv, proto, cli, wg)| VpnHop {
            server_host: &srv.host,
            protocol: proto,
            client: cli,
            wg_client: wg,
        });

        let config_json = build_client_xray_config_json(
            &entry_hop,
            exit_hop.as_ref(),
            routing_mode,
            &xray_split,
        )?;
        fs::write(&config_path, config_json.as_bytes())?;

        let test_out = make_command(&xray_bin)
            .args([
                "run",
                "-test",
                "-format",
                "json",
                "-config",
                &config_path.to_string_lossy(),
            ])
            .output()
            .await?;
        if !test_out.status.success() {
            let err_text = String::from_utf8_lossy(&test_out.stderr).trim().to_string();
            let out_text = String::from_utf8_lossy(&test_out.stdout).trim().to_string();
            let details = if err_text.is_empty() {
                out_text
            } else {
                err_text
            };
            return Err(VpnError::InvalidConfig(details));
        }

        let mut child = make_command(&xray_bin)
            .args([
                "run",
                "-format",
                "json",
                "-config",
                &config_path.to_string_lossy(),
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|err| VpnError::StartFailed(err.to_string()))?;

        let mut ready = false;
        for _ in 0..25 {
            if let Ok(Some(exit_status)) = child.try_wait() {
                let mut stderr_buf = String::new();
                if let Some(mut stderr) = child.stderr.take() {
                    let _ =
                        tokio::io::AsyncReadExt::read_to_string(&mut stderr, &mut stderr_buf).await;
                }
                let detail = if stderr_buf.trim().is_empty() {
                    format!("exited with {exit_status}")
                } else {
                    stderr_buf.trim().to_string()
                };
                return Err(VpnError::StartFailed(detail));
            }
            if TcpStream::connect((LOCAL_PROXY_HOST, LOCAL_HTTP_PORT))
                .await
                .is_ok()
            {
                ready = true;
                break;
            }
            sleep(Duration::from_millis(100)).await;
        }

        if !ready {
            let _ = child.kill().await;
            return Err(VpnError::StartFailed(
                "local proxy port did not open in time".to_string(),
            ));
        }

        let mut tun_pid_path = None;
        if use_tun {
            let singbox_bin = match ensure_local_singbox(&self.data_dir).await {
                Ok(path) => path,
                Err(err) => {
                    let _ = child.kill().await;
                    return Err(VpnError::Tun(err.to_string()));
                }
            };
            let sb_cfg_path = runtime_dir.join("singbox-tun.json");
            let sb_pid_path = runtime_dir.join("singbox-tun.pid");
            let sb_log_path = runtime_dir.join("singbox-tun.log");
            let sb_json = match build_singbox_tun_config_json(
                LOCAL_SOCKS_PORT,
                &server.host,
                split.mode.unwrap_or(SplitMode::Bypass),
                &split.apps,
                &split.domains,
            ) {
                Ok(raw) => raw,
                Err(err) => {
                    let _ = child.kill().await;
                    return Err(VpnError::Tun(err.to_string()));
                }
            };
            fs::write(&sb_cfg_path, sb_json.as_bytes())?;
            if let Err(err) =
                start_tun_elevated(&singbox_bin, &sb_cfg_path, &sb_pid_path, &sb_log_path)
            {
                let _ = child.kill().await;
                return Err(VpnError::Tun(err.to_string()));
            }
            tun_pid_path = Some(sb_pid_path);
        } else if let Err(err) =
            enable_system_proxy(LOCAL_PROXY_HOST, LOCAL_HTTP_PORT, LOCAL_SOCKS_PORT)
        {
            let _ = child.kill().await;
            return Err(VpnError::SysProxy(err));
        }

        let probe = probe_via_proxy().await;
        let status = VpnStatus {
            connected: true,
            tunnel_healthy: probe.healthy,
            tun_active: use_tun,
            server_id: Some(server.id),
            server_name: Some(server.name.clone()),
            exit_server_id: exit_server.map(|(srv, _, _, _)| srv.id),
            exit_server_name: exit_server.map(|(srv, _, _, _)| srv.name.clone()),
            protocol: Some(protocol.kind.as_str().to_string()),
            protocol_title: Some(protocol.kind.title().to_string()),
            routing_mode: routing_mode.as_str().to_string(),
            local_http_port: LOCAL_HTTP_PORT,
            local_socks_port: LOCAL_SOCKS_PORT,
            public_ip: probe.public_ip,
            latency_ms: probe.latency_ms,
        };

        let mut guard = self.runtime.lock().await;
        guard.child = Some(child);
        guard.tun_pid_path = tun_pid_path;
        guard.status = status.clone();
        Ok(status)
    }

    pub async fn disconnect(&self) -> Result<VpnStatus, VpnError> {
        let _ = disable_system_proxy();
        let mut guard = self.runtime.lock().await;
        if let Some(pid_path) = guard.tun_pid_path.take() {
            stop_tun_elevated(&pid_path);
        }
        if let Some(mut child) = guard.child.take() {
            let _ = child.kill().await;
            let _ = child.wait().await;
        }
        let next = VpnStatus {
            routing_mode: guard.status.routing_mode.clone(),
            ..VpnStatus::default()
        };
        guard.status = next.clone();
        Ok(next)
    }

    pub async fn probe_network(
        &self,
        fallback_host: Option<&str>,
        fallback_port: Option<u16>,
    ) -> NetworkProbe {
        let connected = self.status().await.connected;
        let probe = if connected {
            probe_via_proxy().await
        } else {
            let latency_ms = match (fallback_host, fallback_port) {
                (Some(host), Some(port)) => measure_tcp_ping(host, port).await,
                _ => None,
            };
            let public_ip = fetch_public_ip(false).await;
            NetworkProbe {
                healthy: public_ip.is_some(),
                public_ip,
                latency_ms,
            }
        };

        let mut guard = self.runtime.lock().await;
        if guard.status.connected {
            guard.status.tunnel_healthy = probe.healthy;
        }
        guard.status.public_ip = probe.public_ip.clone();
        guard.status.latency_ms = probe.latency_ms;
        probe
    }

    pub fn shutdown_sync(&self) {
        let _ = disable_system_proxy();
        if let Ok(mut guard) = self.runtime.try_lock() {
            if let Some(pid_path) = guard.tun_pid_path.take() {
                stop_tun_elevated(&pid_path);
            }
            if let Some(mut child) = guard.child.take() {
                let _ = child.start_kill();
            }
        }
    }
}

fn build_single_outbound(
    tag: &str,
    hop: &VpnHop<'_>,
    dialer_proxy: Option<&str>,
) -> Result<Value, VpnError> {
    let mut outbound = match (hop.protocol.kind, &hop.protocol.settings) {
        (
            ProtocolKind::VlessVision,
            ProtocolSettings::VlessReality {
                public_key,
                short_id,
                sni,
                ..
            },
        ) => json!({
            "tag": tag,
            "protocol": "vless",
            "settings": {
                "vnext": [
                    {
                        "address": hop.server_host,
                        "port": hop.protocol.port,
                        "users": [
                            {
                                "id": hop.client.uuid,
                                "encryption": "none",
                                "flow": "xtls-rprx-vision"
                            }
                        ]
                    }
                ]
            },
            "streamSettings": {
                "network": "tcp",
                "security": "reality",
                "realitySettings": {
                    "serverName": sni,
                    "fingerprint": "chrome",
                    "publicKey": public_key,
                    "shortId": short_id,
                    "spiderX": "/"
                }
            }
        }),
        (
            ProtocolKind::VlessXhttp,
            ProtocolSettings::VlessReality {
                public_key,
                short_id,
                sni,
                xhttp_path,
                ..
            },
        ) => json!({
            "tag": tag,
            "protocol": "vless",
            "settings": {
                "vnext": [
                    {
                        "address": hop.server_host,
                        "port": hop.protocol.port,
                        "users": [
                            {
                                "id": hop.client.uuid,
                                "encryption": "none",
                                "flow": ""
                            }
                        ]
                    }
                ]
            },
            "streamSettings": {
                "network": "xhttp",
                "xhttpSettings": {
                    "path": xhttp_path.as_deref().unwrap_or("/ray"),
                    "mode": "auto"
                },
                "security": "reality",
                "realitySettings": {
                    "serverName": sni,
                    "fingerprint": "chrome",
                    "publicKey": public_key,
                    "shortId": short_id,
                    "spiderX": "/"
                }
            }
        }),
        (
            ProtocolKind::VlessGrpc,
            ProtocolSettings::VlessReality {
                public_key,
                short_id,
                sni,
                grpc_service_name,
                ..
            },
        ) => json!({
            "tag": tag,
            "protocol": "vless",
            "settings": {
                "vnext": [
                    {
                        "address": hop.server_host,
                        "port": hop.protocol.port,
                        "users": [
                            {
                                "id": hop.client.uuid,
                                "encryption": "none",
                                "flow": ""
                            }
                        ]
                    }
                ]
            },
            "streamSettings": {
                "network": "grpc",
                "grpcSettings": {
                    "serviceName": grpc_service_name.as_deref().unwrap_or("grpc")
                },
                "security": "reality",
                "realitySettings": {
                    "serverName": sni,
                    "fingerprint": "chrome",
                    "publicKey": public_key,
                    "shortId": short_id,
                    "spiderX": "/"
                }
            }
        }),
        (
            ProtocolKind::VlessWs,
            ProtocolSettings::VlessWsTls {
                sni,
                ws_path,
                cert_sha256,
                ..
            },
        ) => json!({
            "tag": tag,
            "protocol": "vless",
            "settings": {
                "vnext": [
                    {
                        "address": hop.server_host,
                        "port": hop.protocol.port,
                        "users": [
                            {
                                "id": hop.client.uuid,
                                "encryption": "none",
                                "flow": ""
                            }
                        ]
                    }
                ]
            },
            "streamSettings": {
                "network": "ws",
                "wsSettings": {
                    "path": ws_path
                },
                "security": "tls",
                "tlsSettings": {
                    "serverName": sni,
                    "alpn": ["http/1.1"],
                    "pinnedPeerCertSha256": cert_sha256,
                    "verifyPeerCertByName": sni
                }
            }
        }),
        (
            ProtocolKind::Hysteria2,
            ProtocolSettings::Hysteria2 {
                sni, cert_sha256, ..
            },
        ) => json!({
            "tag": tag,
            "protocol": "hysteria",
            "settings": {
                "version": 2,
                "address": hop.server_host,
                "port": hop.protocol.port
            },
            "streamSettings": {
                "network": "hysteria",
                "security": "tls",
                "tlsSettings": {
                    "serverName": sni,
                    "alpn": ["h3"],
                    "pinnedPeerCertSha256": cert_sha256,
                    "verifyPeerCertByName": sni
                },
                "hysteriaSettings": {
                    "version": 2,
                    "auth": hop.client.hy2_password
                }
            }
        }),
        (
            ProtocolKind::Shadowsocks2022,
            ProtocolSettings::Shadowsocks2022 { method, server_psk },
        ) => {
            let client_psk = derive_ss2022_client_psk(hop.client);
            json!({
                "tag": tag,
                "protocol": "shadowsocks",
                "settings": {
                    "servers": [
                        {
                            "address": hop.server_host,
                            "port": hop.protocol.port,
                            "method": method,
                            "password": format!("{server_psk}:{client_psk}")
                        }
                    ]
                }
            })
        }
        (
            ProtocolKind::Trojan,
            ProtocolSettings::Trojan {
                sni, cert_sha256, ..
            },
        ) => json!({
            "tag": tag,
            "protocol": "trojan",
            "settings": {
                "servers": [
                    {
                        "address": hop.server_host,
                        "port": hop.protocol.port,
                        "password": hop.client.hy2_password
                    }
                ]
            },
            "streamSettings": {
                "network": "tcp",
                "security": "tls",
                "tlsSettings": {
                    "serverName": sni,
                    "alpn": ["h2", "http/1.1"],
                    "pinnedPeerCertSha256": cert_sha256,
                    "verifyPeerCertByName": sni
                }
            }
        }),
        (
            ProtocolKind::VmessTls,
            ProtocolSettings::VmessWsTls {
                sni,
                ws_path,
                cert_sha256,
                ..
            },
        ) => json!({
            "tag": tag,
            "protocol": "vmess",
            "settings": {
                "vnext": [
                    {
                        "address": hop.server_host,
                        "port": hop.protocol.port,
                        "users": [
                            {
                                "id": hop.client.uuid,
                                "security": "auto"
                            }
                        ]
                    }
                ]
            },
            "streamSettings": {
                "network": "ws",
                "wsSettings": {
                    "path": ws_path
                },
                "security": "tls",
                "tlsSettings": {
                    "serverName": sni,
                    "alpn": ["http/1.1"],
                    "pinnedPeerCertSha256": cert_sha256,
                    "verifyPeerCertByName": sni
                }
            }
        }),
        (
            ProtocolKind::WireGuard,
            ProtocolSettings::WireGuard {
                server_public_key, ..
            },
        ) => {
            let wg = hop.wg_client.ok_or_else(|| {
                VpnError::InvalidConfig("missing WireGuard client key".to_string())
            })?;
            let endpoint_host =
                if hop.server_host.contains(':') && !hop.server_host.starts_with('[') {
                    format!("[{}]", hop.server_host)
                } else {
                    hop.server_host.to_string()
                };
            json!({
                "tag": tag,
                "protocol": "wireguard",
                "settings": {
                    "secretKey": wg.private_key,
                    "address": [format!("{}/32", wg.ip_address)],
                    "peers": [
                        {
                            "publicKey": server_public_key,
                            "endpoint": format!("{endpoint_host}:{}", hop.protocol.port),
                            "allowedIPs": ["0.0.0.0/0"]
                        }
                    ],
                    "mtu": 1420,
                    "noKernelTun": true
                }
            })
        }
        _ => {
            return Err(VpnError::InvalidConfig(
                "unsupported protocol configuration".to_string(),
            ));
        }
    };

    if let Some(dialer) = dialer_proxy
        && let Some(obj) = outbound.as_object_mut()
    {
        let stream = obj.entry("streamSettings").or_insert_with(|| json!({}));
        if let Some(stream_obj) = stream.as_object_mut() {
            stream_obj.insert("sockopt".to_string(), json!({ "dialerProxy": dialer }));
        }
    }

    Ok(outbound)
}

pub fn build_client_xray_config_json(
    entry_hop: &VpnHop<'_>,
    exit_hop: Option<&VpnHop<'_>>,
    routing_mode: RoutingMode,
    split: &SplitTunnelSettings,
) -> Result<String, VpnError> {
    let mut chain_outbounds = Vec::new();
    if let Some(exit) = exit_hop {
        chain_outbounds.push(build_single_outbound("proxy", exit, Some("entry"))?);
        chain_outbounds.push(build_single_outbound("entry", entry_hop, None)?);
    } else {
        chain_outbounds.push(build_single_outbound("proxy", entry_hop, None)?);
    }

    let direct_outbound = json!({
        "tag": "direct",
        "protocol": "freedom"
    });

    let normalized_domains: Vec<String> = split
        .domains
        .iter()
        .filter_map(|d| normalize_domain_suffix(d).map(|norm| format!("domain:{norm}")))
        .collect();

    let only_mode =
        routing_mode == RoutingMode::Global && split.enabled && split.mode == Some(SplitMode::Only);

    let mut outbounds: Vec<Value> = Vec::with_capacity(chain_outbounds.len() + 1);
    match (routing_mode, only_mode) {
        (RoutingMode::Direct, _) | (RoutingMode::Global, true) => {
            outbounds.push(direct_outbound);
            outbounds.extend(chain_outbounds);
        }
        (RoutingMode::Global, false) => {
            outbounds.extend(chain_outbounds);
            outbounds.push(direct_outbound);
        }
    }

    let mut rules: Vec<Value> = Vec::new();
    if routing_mode == RoutingMode::Global {
        rules.push(json!({
            "type": "field",
            "ip": [
                "127.0.0.0/8",
                "10.0.0.0/8",
                "172.16.0.0/12",
                "192.168.0.0/16",
                "169.254.0.0/16",
                "::1/128",
                "fc00::/7"
            ],
            "outboundTag": "direct"
        }));

        if split.enabled && !normalized_domains.is_empty() {
            rules.push(json!({
                "type": "field",
                "domain": normalized_domains,
                "outboundTag": if only_mode { "proxy" } else { "direct" }
            }));
        }
    }

    let config = json!({
        "log": {
            "loglevel": "warning"
        },
        "inbounds": [
            {
                "tag": "socks-in",
                "listen": LOCAL_PROXY_HOST,
                "port": LOCAL_SOCKS_PORT,
                "protocol": "socks",
                "settings": {
                    "udp": true
                },
                "sniffing": {
                    "enabled": true,
                    "destOverride": ["http", "tls", "quic"]
                }
            },
            {
                "tag": "http-in",
                "listen": LOCAL_PROXY_HOST,
                "port": LOCAL_HTTP_PORT,
                "protocol": "http",
                "sniffing": {
                    "enabled": true,
                    "destOverride": ["http", "tls", "quic"]
                }
            }
        ],
        "outbounds": outbounds,
        "routing": {
            "domainStrategy": "AsIs",
            "rules": rules
        }
    });

    Ok(serde_json::to_string_pretty(&config)?)
}

pub fn xray_release_asset_name() -> Result<&'static str, VpnError> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => Ok("Xray-macos-arm64-v8a.zip"),
        ("macos", "x86_64") => Ok("Xray-macos-64.zip"),
        ("windows", "x86_64") => Ok("Xray-windows-64.zip"),
        ("windows", "aarch64") => Ok("Xray-windows-arm64-v8a.zip"),
        ("linux", "x86_64") => Ok("Xray-linux-64.zip"),
        ("linux", "aarch64") => Ok("Xray-linux-arm64-v8a.zip"),
        (os, arch) => Err(VpnError::Download(format!(
            "unsupported platform {os}/{arch}"
        ))),
    }
}

fn xray_binary_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "xray.exe"
    } else {
        "xray"
    }
}

async fn ensure_local_xray(data_dir: &Path) -> Result<PathBuf, VpnError> {
    let bin_dir = data_dir.join("bin");
    fs::create_dir_all(&bin_dir)?;
    let bin_path = bin_dir.join(xray_binary_name());

    if bin_path.is_file() {
        let check = make_command(&bin_path).arg("version").output().await;
        if check.map(|o| o.status.success()).unwrap_or(false) {
            return Ok(bin_path);
        }
    }

    let asset = xray_release_asset_name()?;
    let url = format!("https://github.com/XTLS/Xray-core/releases/latest/download/{asset}");
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .user_agent("iuo-desktop")
        .build()
        .map_err(|err| VpnError::Download(err.to_string()))?;

    let response = http
        .get(&url)
        .send()
        .await
        .map_err(|err| VpnError::Download(err.to_string()))?;
    if !response.status().is_success() {
        return Err(VpnError::Download(format!("HTTP {}", response.status())));
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|err| VpnError::Download(err.to_string()))?;

    let target_name = xray_binary_name();
    let extracted = extract_binary_from_zip(&bytes, target_name)?;
    let tmp_path = bin_dir.join(format!("{target_name}.tmp"));
    fs::write(&tmp_path, &extracted)?;
    set_executable(&tmp_path)?;
    fs::rename(&tmp_path, &bin_path)?;

    Ok(bin_path)
}

fn extract_binary_from_zip(archive_bytes: &[u8], target_name: &str) -> Result<Vec<u8>, VpnError> {
    let mut archive = ZipArchive::new(Cursor::new(archive_bytes))
        .map_err(|e| VpnError::Extract(e.to_string()))?;
    for idx in 0..archive.len() {
        let mut entry = archive
            .by_index(idx)
            .map_err(|e| VpnError::Extract(e.to_string()))?;
        let name = entry.name().rsplit('/').next().unwrap_or(entry.name());
        if name.eq_ignore_ascii_case(target_name) {
            let mut out = Vec::new();
            entry
                .read_to_end(&mut out)
                .map_err(|e| VpnError::Extract(e.to_string()))?;
            return Ok(out);
        }
    }
    Err(VpnError::Extract(format!(
        "binary {target_name} not found in archive"
    )))
}

#[cfg(unix)]
fn set_executable(path: &Path) -> Result<(), VpnError> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(0o755))?;
    Ok(())
}

#[cfg(not(unix))]
fn set_executable(_path: &Path) -> Result<(), VpnError> {
    Ok(())
}

#[cfg(target_os = "windows")]
fn make_command(bin: &Path) -> Command {
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let mut cmd = Command::new(bin);
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

#[cfg(not(target_os = "windows"))]
fn make_command(bin: &Path) -> Command {
    Command::new(bin)
}

async fn probe_via_proxy() -> NetworkProbe {
    let start = Instant::now();
    let public_ip = fetch_public_ip(true).await;
    let latency_ms = public_ip
        .as_ref()
        .map(|_| (start.elapsed().as_millis() as u64).max(1));
    NetworkProbe {
        healthy: public_ip.is_some(),
        public_ip,
        latency_ms,
    }
}

async fn fetch_public_ip(via_proxy: bool) -> Option<String> {
    let mut builder = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .user_agent("iuo-desktop");
    if via_proxy {
        let proxy_url = format!("http://{LOCAL_PROXY_HOST}:{LOCAL_HTTP_PORT}");
        let proxy = reqwest::Proxy::all(&proxy_url).ok()?;
        builder = builder.proxy(proxy);
    } else {
        builder = builder.no_proxy();
    }
    let client = builder.build().ok()?;

    for url in ["https://api.ipify.org", "https://icanhazip.com"] {
        if let Ok(resp) = client.get(url).send().await
            && resp.status().is_success()
            && let Ok(text) = resp.text().await
        {
            let trimmed = text.trim();
            if !trimmed.is_empty() && trimmed.len() <= 64 {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

async fn measure_tcp_ping(host: &str, port: u16) -> Option<u64> {
    let start = Instant::now();
    let target = (host, port);
    match timeout(Duration::from_secs(4), TcpStream::connect(target)).await {
        Ok(Ok(_)) => Some((start.elapsed().as_millis() as u64).max(1)),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::xray::{
        DEFAULT_HY2_SNI, DEFAULT_REALITY_SNI, DEFAULT_TROJAN_SNI, HY2_CERT_PATH, HY2_KEY_PATH,
        TROJAN_CERT_PATH, TROJAN_KEY_PATH,
    };

    fn sample_client() -> VpnClientRecord {
        VpnClientRecord {
            id: 1,
            server_id: 1,
            name: "iuo-desktop".into(),
            uuid: "550e8400-e29b-41d4-a716-446655440000".into(),
            hy2_password: "secret-hy2-password".into(),
            enabled: 1,
            created_at: 1_700_000_000,
        }
    }

    #[test]
    fn builds_valid_client_config_for_vless_vision_with_ru_bypass() {
        let proto = ActiveProtocolConfig {
            kind: ProtocolKind::VlessVision,
            port: 443,
            settings: ProtocolSettings::VlessReality {
                private_key: "priv".into(),
                public_key: "pub123".into(),
                short_id: "0123456789abcdef".into(),
                sni: DEFAULT_REALITY_SNI.into(),
                dest: format!("{DEFAULT_REALITY_SNI}:443"),
                xhttp_path: None,
                grpc_service_name: None,
            },
        };
        let split = SplitTunnelSettings {
            enabled: true,
            mode: Some(SplitMode::Bypass),
            use_tun: false,
            domains: vec![".ru".into(), "yandex.ru".into()],
            apps: vec![],
        };
        let cli = sample_client();
        let hop = VpnHop {
            server_host: "198.51.100.10",
            protocol: &proto,
            client: &cli,
            wg_client: None,
        };
        let raw = build_client_xray_config_json(&hop, None, RoutingMode::Global, &split).unwrap();
        let parsed: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(parsed["outbounds"][0]["tag"], "proxy");
        assert!(raw.contains("domain:ru"));
    }

    #[test]
    fn builds_valid_client_config_for_all_protocols_and_multihop_chain() {
        let cli = sample_client();

        let hy2 = ActiveProtocolConfig {
            kind: ProtocolKind::Hysteria2,
            port: 8443,
            settings: ProtocolSettings::Hysteria2 {
                sni: DEFAULT_HY2_SNI.into(),
                cert_path: HY2_CERT_PATH.into(),
                key_path: HY2_KEY_PATH.into(),
                cert_sha256: "aa".repeat(32),
            },
        };
        let hy2_hop = VpnHop {
            server_host: "198.51.100.10",
            protocol: &hy2,
            client: &cli,
            wg_client: None,
        };
        let raw_hy2 = build_client_xray_config_json(
            &hy2_hop,
            None,
            RoutingMode::Direct,
            &SplitTunnelSettings::default(),
        )
        .unwrap();
        assert!(!raw_hy2.contains("allowInsecure"));
        assert!(raw_hy2.contains("pinnedPeerCertSha256"));

        let ss2022 = ActiveProtocolConfig {
            kind: ProtocolKind::Shadowsocks2022,
            port: 8388,
            settings: ProtocolSettings::Shadowsocks2022 {
                method: "2022-blake3-aes-256-gcm".into(),
                server_psk: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=".into(),
            },
        };
        let trojan = ActiveProtocolConfig {
            kind: ProtocolKind::Trojan,
            port: 8444,
            settings: ProtocolSettings::Trojan {
                sni: DEFAULT_TROJAN_SNI.into(),
                cert_path: TROJAN_CERT_PATH.into(),
                key_path: TROJAN_KEY_PATH.into(),
                cert_sha256: "bb".repeat(32),
            },
        };
        let entry_hop = VpnHop {
            server_host: "198.51.100.10",
            protocol: &trojan,
            client: &cli,
            wg_client: None,
        };
        let exit_hop = VpnHop {
            server_host: "203.0.113.20",
            protocol: &ss2022,
            client: &cli,
            wg_client: None,
        };
        let raw_chain = build_client_xray_config_json(
            &entry_hop,
            Some(&exit_hop),
            RoutingMode::Global,
            &SplitTunnelSettings::default(),
        )
        .unwrap();
        let parsed_chain: Value = serde_json::from_str(&raw_chain).unwrap();
        assert_eq!(parsed_chain["outbounds"][0]["tag"], "proxy");
        assert_eq!(parsed_chain["outbounds"][0]["protocol"], "shadowsocks");
        assert_eq!(
            parsed_chain["outbounds"][0]["streamSettings"]["sockopt"]["dialerProxy"],
            "entry"
        );
        assert_eq!(parsed_chain["outbounds"][1]["tag"], "entry");
        assert_eq!(parsed_chain["outbounds"][1]["protocol"], "trojan");

        let wg = ActiveProtocolConfig {
            kind: ProtocolKind::WireGuard,
            port: 51820,
            settings: ProtocolSettings::WireGuard {
                server_private_key: "spriv".into(),
                server_public_key: "spub".into(),
            },
        };
        let wg_cli = WireGuardClientData {
            private_key: "cpriv".into(),
            ip_address: "10.66.66.2".into(),
        };
        let wg_hop = VpnHop {
            server_host: "198.51.100.10",
            protocol: &wg,
            client: &cli,
            wg_client: Some(&wg_cli),
        };
        let raw_wg = build_client_xray_config_json(
            &wg_hop,
            None,
            RoutingMode::Global,
            &SplitTunnelSettings::default(),
        )
        .unwrap();
        assert!(raw_wg.contains("\"protocol\": \"wireguard\""));
        assert!(raw_wg.contains("\"noKernelTun\": true"));
    }

    #[test]
    fn selects_valid_xray_release_asset_for_current_platform() {
        let asset = xray_release_asset_name().unwrap();
        assert!(asset.starts_with("Xray-"));
        assert!(asset.ends_with(".zip"));
    }
}

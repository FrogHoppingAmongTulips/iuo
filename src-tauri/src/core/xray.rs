use crate::core::monitor::XRAY_CONFIG_PATH;
use crate::infra::db::VpnClientRecord;
use crate::infra::ssh::{RemoteExecutor, SshError};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use rand::RngCore;
use rand::rngs::OsRng;
use rcgen::generate_simple_self_signed;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::time::Duration;
use thiserror::Error;

pub const XRAY_BIN_PATH: &str = "/usr/local/bin/xray";
pub const XRAY_NEXT_CONFIG_PATH: &str = "/usr/local/etc/xray/config.next.json";
pub const XRAY_API_ADDR: &str = "127.0.0.1:10085";
pub const HY2_CERT_PATH: &str = "/usr/local/etc/xray/certs/hy2.crt";
pub const HY2_KEY_PATH: &str = "/usr/local/etc/xray/certs/hy2.key";
pub const TROJAN_CERT_PATH: &str = "/usr/local/etc/xray/certs/trojan.crt";
pub const TROJAN_KEY_PATH: &str = "/usr/local/etc/xray/certs/trojan.key";
pub const VLESS_WS_CERT_PATH: &str = "/usr/local/etc/xray/certs/vless_ws.crt";
pub const VLESS_WS_KEY_PATH: &str = "/usr/local/etc/xray/certs/vless_ws.key";
pub const VMESS_CERT_PATH: &str = "/usr/local/etc/xray/certs/vmess.crt";
pub const VMESS_KEY_PATH: &str = "/usr/local/etc/xray/certs/vmess.key";
pub const SS2022_METHOD: &str = "2022-blake3-aes-256-gcm";
pub const DEFAULT_REALITY_SNI: &str = "www.microsoft.com";
pub const DEFAULT_HY2_SNI: &str = "cloudflare-dns.com";
pub const DEFAULT_TROJAN_SNI: &str = "www.cloudflare.com";
const INSTALL_TIMEOUT: Duration = Duration::from_secs(180);

#[derive(Debug, Error)]
pub enum XrayError {
    #[error("{0}")]
    Ssh(#[from] SshError),
    #[error("Failed to install Xray-core: {0}")]
    InstallFailed(String),
    #[error("Failed to generate REALITY keys: {0}")]
    KeygenFailed(String),
    #[error("Failed to generate TLS certificate: {0}")]
    CertFailed(String),
    #[error("Xray config validation failed: {0}")]
    ValidationFailed(String),
    #[error("Failed to apply Xray config: {0}")]
    ApplyFailed(String),
    #[error("Failed to serialize protocol settings: {0}")]
    Serde(#[from] serde_json::Error),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ProtocolKind {
    VlessVision,
    VlessXhttp,
    VlessGrpc,
    VlessWs,
    Hysteria2,
    Shadowsocks2022,
    Trojan,
    VmessTls,
    WireGuard,
}

impl ProtocolKind {
    pub const ALL: [ProtocolKind; 9] = [
        ProtocolKind::VlessVision,
        ProtocolKind::VlessXhttp,
        ProtocolKind::VlessGrpc,
        ProtocolKind::VlessWs,
        ProtocolKind::Hysteria2,
        ProtocolKind::Shadowsocks2022,
        ProtocolKind::Trojan,
        ProtocolKind::VmessTls,
        ProtocolKind::WireGuard,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::VlessVision => "vless_vision",
            Self::VlessXhttp => "vless_xhttp",
            Self::VlessGrpc => "vless_grpc",
            Self::VlessWs => "vless_ws",
            Self::Hysteria2 => "hysteria2",
            Self::Shadowsocks2022 => "shadowsocks_2022",
            Self::Trojan => "trojan",
            Self::VmessTls => "vmess_tls",
            Self::WireGuard => "wireguard",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "vless_vision" => Some(Self::VlessVision),
            "vless_xhttp" => Some(Self::VlessXhttp),
            "vless_grpc" => Some(Self::VlessGrpc),
            "vless_ws" => Some(Self::VlessWs),
            "hysteria2" => Some(Self::Hysteria2),
            "shadowsocks_2022" => Some(Self::Shadowsocks2022),
            "trojan" => Some(Self::Trojan),
            "vmess_tls" => Some(Self::VmessTls),
            "wireguard" => Some(Self::WireGuard),
            _ => None,
        }
    }

    pub fn title(self) -> &'static str {
        match self {
            Self::VlessVision => "VLESS REALITY Vision",
            Self::VlessXhttp => "VLESS REALITY XHTTP",
            Self::VlessGrpc => "VLESS REALITY gRPC",
            Self::VlessWs => "VLESS WebSocket TLS",
            Self::Hysteria2 => "Hysteria 2",
            Self::Shadowsocks2022 => "Shadowsocks 2022",
            Self::Trojan => "Trojan TLS",
            Self::VmessTls => "VMess WS TLS",
            Self::WireGuard => "WireGuard",
        }
    }

    pub fn default_port(self) -> u16 {
        match self {
            Self::VlessVision => 443,
            Self::VlessXhttp => 8443,
            Self::VlessGrpc => 2053,
            Self::VlessWs => 2083,
            Self::Hysteria2 => 443,
            Self::Shadowsocks2022 => 8388,
            Self::Trojan => 8444,
            Self::VmessTls => 2087,
            Self::WireGuard => 51820,
        }
    }

    pub fn candidate_ports(self) -> &'static [u16] {
        match self {
            Self::VlessVision => &[443, 2053, 2083, 2087],
            Self::VlessXhttp => &[8443, 2096, 2087, 2053],
            Self::VlessGrpc => &[2053, 2083, 2087, 2096, 8445],
            Self::VlessWs => &[2083, 2096, 8446, 9444],
            Self::Hysteria2 => &[443, 8443, 2053, 2083, 2096],
            Self::Shadowsocks2022 => &[8388, 8389, 8390, 9388],
            Self::Trojan => &[8444, 2083, 2087, 2096, 9443],
            Self::VmessTls => &[2087, 2096, 8447, 9445],
            Self::WireGuard => &[51820, 51821, 51822, 4500],
        }
    }

    pub fn transport_proto(self) -> &'static str {
        match self {
            Self::VlessVision
            | Self::VlessXhttp
            | Self::VlessGrpc
            | Self::VlessWs
            | Self::Shadowsocks2022
            | Self::Trojan
            | Self::VmessTls => "tcp",
            Self::Hysteria2 | Self::WireGuard => "udp",
        }
    }

    pub fn is_xray(self) -> bool {
        !matches!(self, Self::WireGuard)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ProtocolSettings {
    VlessReality {
        private_key: String,
        public_key: String,
        short_id: String,
        sni: String,
        dest: String,
        #[serde(default)]
        xhttp_path: Option<String>,
        #[serde(default)]
        grpc_service_name: Option<String>,
    },
    VlessWsTls {
        sni: String,
        ws_path: String,
        cert_path: String,
        key_path: String,
        cert_sha256: String,
    },
    Hysteria2 {
        sni: String,
        cert_path: String,
        key_path: String,
        cert_sha256: String,
    },
    Shadowsocks2022 {
        method: String,
        server_psk: String,
    },
    Trojan {
        sni: String,
        cert_path: String,
        key_path: String,
        cert_sha256: String,
    },
    VmessWsTls {
        sni: String,
        ws_path: String,
        cert_path: String,
        key_path: String,
        cert_sha256: String,
    },
    WireGuard {
        server_private_key: String,
        server_public_key: String,
    },
}

#[derive(Debug, Clone)]
pub struct ActiveProtocolConfig {
    pub kind: ProtocolKind,
    pub port: u16,
    pub settings: ProtocolSettings,
}

#[derive(Debug, Clone)]
pub struct RealityKeyPair {
    pub private_key: String,
    pub public_key: String,
}

#[derive(Debug, Clone)]
pub struct SelfSignedTls {
    pub cert_pem: String,
    pub key_pem: String,
    pub sha256_pin: String,
}

#[derive(Debug, Clone, Default)]
pub struct XrayClientTraffic {
    pub uplink_bytes: i64,
    pub downlink_bytes: i64,
}

pub async fn ensure_xray_installed<E: RemoteExecutor>(
    executor: &E,
    require_hysteria2: bool,
) -> Result<String, XrayError> {
    let check = executor
        .exec("if [ -x /usr/local/bin/xray ]; then /usr/local/bin/xray version | head -n1; fi")
        .await?;
    let existing = check.stdout.trim();
    if !existing.is_empty() {
        let needs_upgrade =
            require_hysteria2 && !version_supports_hysteria2(existing).unwrap_or(false);
        if !needs_upgrade {
            return Ok(existing.to_string());
        }
    }

    let install_cmd = "set -e; export DEBIAN_FRONTEND=noninteractive; if ! command -v curl >/dev/null 2>&1 || ! command -v unzip >/dev/null 2>&1; then apt-get update -qq && apt-get install -y -qq curl unzip; fi; bash -c \"$(curl -fsSL https://github.com/XTLS/Xray-install/raw/main/install-release.sh)\" @ install && systemctl enable xray >/dev/null 2>&1 || true";
    let install_out = executor
        .exec_with_timeout(install_cmd, INSTALL_TIMEOUT)
        .await?;
    if !install_out.success() {
        let details = if install_out.stderr.trim().is_empty() {
            install_out.stdout.trim()
        } else {
            install_out.stderr.trim()
        };
        return Err(XrayError::InstallFailed(details.to_string()));
    }

    let verify = executor
        .exec("/usr/local/bin/xray version | head -n1")
        .await?;
    if !verify.success() || verify.stdout.trim().is_empty() {
        return Err(XrayError::InstallFailed(
            "Xray binary not found after installation".into(),
        ));
    }
    Ok(verify.stdout.trim().to_string())
}

pub async fn generate_reality_keypair<E: RemoteExecutor>(
    executor: &E,
) -> Result<RealityKeyPair, XrayError> {
    let output = executor.exec("/usr/local/bin/xray x25519").await?;
    if !output.success() {
        return Err(XrayError::KeygenFailed(output.stderr.trim().to_string()));
    }
    parse_x25519_output(&output.stdout)
}

pub fn parse_x25519_output(raw: &str) -> Result<RealityKeyPair, XrayError> {
    let mut private_key = None;
    let mut public_key = None;

    for line in raw.lines() {
        let Some((label, value)) = line.split_once(':') else {
            continue;
        };
        let label_norm = label.trim().to_lowercase();
        let val = value.trim();
        if val.is_empty() {
            continue;
        }
        if label_norm.contains("private") {
            private_key = Some(val.to_string());
        } else if label_norm.contains("public") || label_norm == "password" {
            public_key = Some(val.to_string());
        }
    }

    match (private_key, public_key) {
        (Some(private_key), Some(public_key)) => Ok(RealityKeyPair {
            private_key,
            public_key,
        }),
        _ => Err(XrayError::KeygenFailed(
            "failed to extract key pair from xray x25519 output".into(),
        )),
    }
}

pub fn generate_self_signed_tls(sni: &str) -> Result<SelfSignedTls, XrayError> {
    let certified = generate_simple_self_signed(vec![sni.to_string()])
        .map_err(|err| XrayError::CertFailed(err.to_string()))?;
    let der = certified.cert.der();
    let digest = Sha256::digest(der.as_ref());
    let sha256_pin = hex::encode(digest);
    Ok(SelfSignedTls {
        cert_pem: certified.cert.pem(),
        key_pem: certified.signing_key.serialize_pem(),
        sha256_pin,
    })
}

pub fn generate_random_hex(byte_len: usize) -> String {
    let mut buf = vec![0u8; byte_len];
    OsRng.fill_bytes(&mut buf);
    hex::encode(buf)
}

pub fn generate_random_base64(byte_len: usize) -> String {
    let mut buf = vec![0u8; byte_len];
    OsRng.fill_bytes(&mut buf);
    STANDARD.encode(buf)
}

pub fn derive_ss2022_client_psk(client: &VpnClientRecord) -> String {
    let digest = Sha256::digest(format!(
        "iuo-ss2022:{}:{}",
        client.uuid, client.hy2_password
    ));
    STANDARD.encode(digest)
}

pub fn build_xray_config_json(
    protocols: &[ActiveProtocolConfig],
    clients: &[VpnClientRecord],
) -> Result<String, XrayError> {
    let mut inbounds = Vec::with_capacity(protocols.len());

    for proto in protocols {
        match (proto.kind, &proto.settings) {
            (
                ProtocolKind::VlessVision,
                ProtocolSettings::VlessReality {
                    private_key,
                    short_id,
                    sni,
                    dest,
                    ..
                },
            ) => {
                let xray_clients: Vec<Value> = clients
                    .iter()
                    .filter(|c| c.enabled != 0)
                    .map(|c| {
                        json!({
                            "id": c.uuid,
                            "flow": "xtls-rprx-vision",
                            "email": format!("iuo-u{}-vision", c.id),
                            "level": 0,
                        })
                    })
                    .collect();

                inbounds.push(json!({
                    "tag": "vless-vision",
                    "listen": "0.0.0.0",
                    "port": proto.port,
                    "protocol": "vless",
                    "settings": {
                        "clients": xray_clients,
                        "decryption": "none",
                    },
                    "streamSettings": {
                        "network": "tcp",
                        "security": "reality",
                        "realitySettings": {
                            "show": false,
                            "dest": dest,
                            "xver": 0,
                            "serverNames": [sni],
                            "privateKey": private_key,
                            "shortIds": [short_id],
                        }
                    },
                    "sniffing": {
                        "enabled": true,
                        "destOverride": ["http", "tls", "quic"],
                        "routeOnly": true,
                    }
                }));
            }
            (
                ProtocolKind::VlessXhttp,
                ProtocolSettings::VlessReality {
                    private_key,
                    short_id,
                    sni,
                    dest,
                    xhttp_path,
                    ..
                },
            ) => {
                let xray_clients: Vec<Value> = clients
                    .iter()
                    .filter(|c| c.enabled != 0)
                    .map(|c| {
                        json!({
                            "id": c.uuid,
                            "flow": "",
                            "email": format!("iuo-u{}-xhttp", c.id),
                            "level": 0,
                        })
                    })
                    .collect();
                let path = xhttp_path.as_deref().unwrap_or("/ray");

                inbounds.push(json!({
                    "tag": "vless-xhttp",
                    "listen": "0.0.0.0",
                    "port": proto.port,
                    "protocol": "vless",
                    "settings": {
                        "clients": xray_clients,
                        "decryption": "none",
                    },
                    "streamSettings": {
                        "network": "xhttp",
                        "xhttpSettings": {
                            "path": path,
                            "mode": "auto",
                        },
                        "security": "reality",
                        "realitySettings": {
                            "show": false,
                            "dest": dest,
                            "xver": 0,
                            "serverNames": [sni],
                            "privateKey": private_key,
                            "shortIds": [short_id],
                        }
                    },
                    "sniffing": {
                        "enabled": true,
                        "destOverride": ["http", "tls", "quic"],
                        "routeOnly": true,
                    }
                }));
            }
            (
                ProtocolKind::VlessGrpc,
                ProtocolSettings::VlessReality {
                    private_key,
                    short_id,
                    sni,
                    dest,
                    grpc_service_name,
                    ..
                },
            ) => {
                let xray_clients: Vec<Value> = clients
                    .iter()
                    .filter(|c| c.enabled != 0)
                    .map(|c| {
                        json!({
                            "id": c.uuid,
                            "flow": "",
                            "email": format!("iuo-u{}-grpc", c.id),
                            "level": 0,
                        })
                    })
                    .collect();
                let service_name = grpc_service_name.as_deref().unwrap_or("grpc");

                inbounds.push(json!({
                    "tag": "vless-grpc",
                    "listen": "0.0.0.0",
                    "port": proto.port,
                    "protocol": "vless",
                    "settings": {
                        "clients": xray_clients,
                        "decryption": "none",
                    },
                    "streamSettings": {
                        "network": "grpc",
                        "grpcSettings": {
                            "serviceName": service_name,
                        },
                        "security": "reality",
                        "realitySettings": {
                            "show": false,
                            "dest": dest,
                            "xver": 0,
                            "serverNames": [sni],
                            "privateKey": private_key,
                            "shortIds": [short_id],
                        }
                    },
                    "sniffing": {
                        "enabled": true,
                        "destOverride": ["http", "tls", "quic"],
                        "routeOnly": true,
                    }
                }));
            }
            (
                ProtocolKind::Hysteria2,
                ProtocolSettings::Hysteria2 {
                    cert_path,
                    key_path,
                    ..
                },
            ) => {
                let hy2_clients: Vec<Value> = clients
                    .iter()
                    .filter(|c| c.enabled != 0)
                    .map(|c| {
                        json!({
                            "auth": c.hy2_password,
                            "email": format!("iuo-u{}-hy2", c.id),
                            "level": 0,
                        })
                    })
                    .collect();

                inbounds.push(json!({
                    "tag": "hysteria2",
                    "listen": "0.0.0.0",
                    "port": proto.port,
                    "protocol": "hysteria",
                    "settings": {
                        "version": 2,
                        "clients": hy2_clients,
                    },
                    "streamSettings": {
                        "network": "hysteria",
                        "security": "tls",
                        "tlsSettings": {
                            "alpn": ["h3"],
                            "certificates": [
                                {
                                    "certificateFile": cert_path,
                                    "keyFile": key_path,
                                }
                            ]
                        },
                        "hysteriaSettings": {
                            "version": 2,
                        }
                    },
                    "sniffing": {
                        "enabled": true,
                        "destOverride": ["http", "tls", "quic"],
                        "routeOnly": true,
                    }
                }));
            }
            (
                ProtocolKind::Trojan,
                ProtocolSettings::Trojan {
                    cert_path,
                    key_path,
                    ..
                },
            ) => {
                let trojan_clients: Vec<Value> = clients
                    .iter()
                    .filter(|c| c.enabled != 0)
                    .map(|c| {
                        json!({
                            "password": c.hy2_password,
                            "email": format!("iuo-u{}-trojan", c.id),
                            "level": 0,
                        })
                    })
                    .collect();

                inbounds.push(json!({
                    "tag": "trojan",
                    "listen": "0.0.0.0",
                    "port": proto.port,
                    "protocol": "trojan",
                    "settings": {
                        "clients": trojan_clients,
                    },
                    "streamSettings": {
                        "network": "tcp",
                        "security": "tls",
                        "tlsSettings": {
                            "alpn": ["h2", "http/1.1"],
                            "certificates": [
                                {
                                    "certificateFile": cert_path,
                                    "keyFile": key_path,
                                }
                            ]
                        }
                    },
                    "sniffing": {
                        "enabled": true,
                        "destOverride": ["http", "tls", "quic"],
                        "routeOnly": true,
                    }
                }));
            }
            (
                ProtocolKind::VlessWs,
                ProtocolSettings::VlessWsTls {
                    ws_path,
                    cert_path,
                    key_path,
                    ..
                },
            ) => {
                let xray_clients: Vec<Value> = clients
                    .iter()
                    .filter(|c| c.enabled != 0)
                    .map(|c| {
                        json!({
                            "id": c.uuid,
                            "flow": "",
                            "email": format!("iuo-u{}-ws", c.id),
                            "level": 0,
                        })
                    })
                    .collect();

                inbounds.push(json!({
                    "tag": "vless-ws",
                    "listen": "0.0.0.0",
                    "port": proto.port,
                    "protocol": "vless",
                    "settings": {
                        "clients": xray_clients,
                        "decryption": "none",
                    },
                    "streamSettings": {
                        "network": "ws",
                        "wsSettings": {
                            "path": ws_path,
                        },
                        "security": "tls",
                        "tlsSettings": {
                            "alpn": ["http/1.1"],
                            "certificates": [
                                {
                                    "certificateFile": cert_path,
                                    "keyFile": key_path,
                                }
                            ]
                        }
                    },
                    "sniffing": {
                        "enabled": true,
                        "destOverride": ["http", "tls", "quic"],
                        "routeOnly": true,
                    }
                }));
            }
            (
                ProtocolKind::Shadowsocks2022,
                ProtocolSettings::Shadowsocks2022 { method, server_psk },
            ) => {
                let ss_clients: Vec<Value> = clients
                    .iter()
                    .filter(|c| c.enabled != 0)
                    .map(|c| {
                        json!({
                            "password": derive_ss2022_client_psk(c),
                            "email": format!("iuo-u{}-ss2022", c.id),
                            "level": 0,
                        })
                    })
                    .collect();

                inbounds.push(json!({
                    "tag": "shadowsocks-2022",
                    "listen": "0.0.0.0",
                    "port": proto.port,
                    "protocol": "shadowsocks",
                    "settings": {
                        "method": method,
                        "password": server_psk,
                        "network": "tcp,udp",
                        "clients": ss_clients,
                    }
                }));
            }
            (
                ProtocolKind::VmessTls,
                ProtocolSettings::VmessWsTls {
                    ws_path,
                    cert_path,
                    key_path,
                    ..
                },
            ) => {
                let vmess_clients: Vec<Value> = clients
                    .iter()
                    .filter(|c| c.enabled != 0)
                    .map(|c| {
                        json!({
                            "id": c.uuid,
                            "email": format!("iuo-u{}-vmess", c.id),
                            "level": 0,
                        })
                    })
                    .collect();

                inbounds.push(json!({
                    "tag": "vmess-tls",
                    "listen": "0.0.0.0",
                    "port": proto.port,
                    "protocol": "vmess",
                    "settings": {
                        "clients": vmess_clients,
                    },
                    "streamSettings": {
                        "network": "ws",
                        "wsSettings": {
                            "path": ws_path,
                        },
                        "security": "tls",
                        "tlsSettings": {
                            "alpn": ["http/1.1"],
                            "certificates": [
                                {
                                    "certificateFile": cert_path,
                                    "keyFile": key_path,
                                }
                            ]
                        }
                    },
                    "sniffing": {
                        "enabled": true,
                        "destOverride": ["http", "tls", "quic"],
                        "routeOnly": true,
                    }
                }));
            }
            _ => {}
        }
    }

    let config = json!({
        "log": {
            "loglevel": "warning"
        },
        "stats": {},
        "api": {
            "tag": "api",
            "listen": XRAY_API_ADDR,
            "services": ["StatsService"]
        },
        "policy": {
            "levels": {
                "0": {
                    "statsUserUplink": true,
                    "statsUserDownlink": true,
                    "statsUserOnline": true
                }
            },
            "system": {
                "statsInboundUplink": true,
                "statsInboundDownlink": true
            }
        },
        "inbounds": inbounds,
        "outbounds": [
            {
                "tag": "direct",
                "protocol": "freedom"
            },
            {
                "tag": "block",
                "protocol": "blackhole"
            }
        ]
    });

    Ok(serde_json::to_string_pretty(&config)?)
}

pub async fn query_xray_client_stats<E: RemoteExecutor>(
    executor: &E,
) -> HashMap<i64, XrayClientTraffic> {
    let cmd = format!(
        "if [ -x {XRAY_BIN_PATH} ]; then {XRAY_BIN_PATH} api statsquery --server={XRAY_API_ADDR} -pattern 'user>>>' 2>/dev/null || true; fi"
    );
    let Ok(out) = executor.exec(&cmd).await else {
        return HashMap::new();
    };
    parse_xray_statsquery_json(&out.stdout)
}

pub fn parse_xray_statsquery_json(raw: &str) -> HashMap<i64, XrayClientTraffic> {
    let mut map: HashMap<i64, XrayClientTraffic> = HashMap::new();
    let Ok(parsed) = serde_json::from_str::<Value>(raw.trim()) else {
        return map;
    };
    let Some(entries) = parsed.get("stat").and_then(Value::as_array) else {
        return map;
    };

    for item in entries {
        let Some(name) = item.get("name").and_then(Value::as_str) else {
            continue;
        };
        let value = item
            .get("value")
            .and_then(|v| v.as_i64().or_else(|| v.as_str()?.parse::<i64>().ok()))
            .unwrap_or(0);
        let parts: Vec<&str> = name.split(">>>").collect();
        if parts.len() != 4 || parts[0] != "user" || parts[2] != "traffic" {
            continue;
        }
        let Some(rest) = parts[1].strip_prefix("iuo-u") else {
            continue;
        };
        let id_str = rest.split('-').next().unwrap_or("");
        let Ok(client_id) = id_str.parse::<i64>() else {
            continue;
        };
        let entry = map.entry(client_id).or_default();
        match parts[3] {
            "uplink" => entry.uplink_bytes = entry.uplink_bytes.saturating_add(value),
            "downlink" => entry.downlink_bytes = entry.downlink_bytes.saturating_add(value),
            _ => {}
        }
    }
    map
}

pub async fn apply_xray_config<E: RemoteExecutor>(
    executor: &E,
    config_json: &str,
    has_active_protocols: bool,
) -> Result<(), XrayError> {
    if !has_active_protocols {
        let stop_cmd = format!(
            "systemctl stop xray 2>/dev/null || true; rm -f {XRAY_CONFIG_PATH} {XRAY_NEXT_CONFIG_PATH}"
        );
        let stop_out = executor.exec(&stop_cmd).await?;
        if !stop_out.success() {
            return Err(XrayError::ApplyFailed(stop_out.stderr.trim().to_string()));
        }
        return Ok(());
    }

    executor
        .write_file_atomic(XRAY_NEXT_CONFIG_PATH, config_json.as_bytes(), "644")
        .await?;

    let test_cmd = build_test_config_command();
    let test_out = executor.exec(&test_cmd).await?;
    if !test_out.success() {
        let _ = executor
            .exec(&format!("rm -f {XRAY_NEXT_CONFIG_PATH}"))
            .await;
        let details = if test_out.stderr.trim().is_empty() {
            test_out.stdout.trim()
        } else {
            test_out.stderr.trim()
        };
        return Err(XrayError::ValidationFailed(details.to_string()));
    }

    let promote_cmd = format!(
        "set -e; mv -f {XRAY_NEXT_CONFIG_PATH} {XRAY_CONFIG_PATH}; systemctl restart xray; systemctl is-active xray"
    );
    let promote_out = executor.exec(&promote_cmd).await?;
    if !promote_out.success() {
        let details = if promote_out.stderr.trim().is_empty() {
            promote_out.stdout.trim()
        } else {
            promote_out.stderr.trim()
        };
        return Err(XrayError::ApplyFailed(details.to_string()));
    }

    Ok(())
}

pub fn build_test_config_command() -> String {
    format!("{XRAY_BIN_PATH} run -test -format json -config {XRAY_NEXT_CONFIG_PATH}")
}

pub async fn set_tls_key_permissions<E: RemoteExecutor>(
    executor: &E,
    cert_path: &str,
    key_path: &str,
) -> Result<(), XrayError> {
    let cmd = format!(
        "set -e; XRAY_USER=$(systemctl show -p User --value xray 2>/dev/null | tr -d '[:space:]' || true); if [ -n \"$XRAY_USER\" ] && id \"$XRAY_USER\" >/dev/null 2>&1; then chown \"$XRAY_USER\" {cert_path} {key_path}; chmod 600 {key_path}; else chmod 644 {key_path}; fi; chmod 644 {cert_path}"
    );
    let out = executor.exec(&cmd).await?;
    if !out.success() {
        return Err(XrayError::CertFailed(out.stderr.trim().to_string()));
    }
    Ok(())
}

pub async fn remove_tls_certs<E: RemoteExecutor>(
    executor: &E,
    cert_path: &str,
    key_path: &str,
) -> Result<(), XrayError> {
    let cmd = format!("rm -f {cert_path} {key_path}");
    let out = executor.exec(&cmd).await?;
    if !out.success() {
        return Err(XrayError::ApplyFailed(out.stderr.trim().to_string()));
    }
    Ok(())
}

pub async fn uninstall_xray_completely<E: RemoteExecutor>(executor: &E) -> Result<(), XrayError> {
    let cmd = "set -e; systemctl stop xray 2>/dev/null || true; systemctl disable xray 2>/dev/null || true; rm -rf /usr/local/bin/xray /usr/local/etc/xray /usr/local/share/xray /var/log/xray /etc/systemd/system/xray.service /etc/systemd/system/xray@.service /etc/systemd/system/xray.service.d; systemctl daemon-reload 2>/dev/null || true";
    let out = executor.exec(cmd).await?;
    if !out.success() {
        let details = if out.stderr.trim().is_empty() {
            out.stdout.trim()
        } else {
            out.stderr.trim()
        };
        return Err(XrayError::ApplyFailed(details.to_string()));
    }
    Ok(())
}

pub fn version_supports_hysteria2(version_line: &str) -> Option<bool> {
    let token = version_line
        .split_whitespace()
        .nth(1)?
        .trim_start_matches('v');
    let mut parts = token.split('.');
    let major = parts.next()?.parse::<u32>().ok()?;
    let minor = parts.next()?.parse::<u32>().ok()?;
    let patch = parts
        .next()
        .and_then(|p| p.parse::<u32>().ok())
        .unwrap_or(0);
    Some((major, minor, patch) >= (26, 3, 27))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_client() -> VpnClientRecord {
        VpnClientRecord {
            id: 7,
            server_id: 1,
            name: "Max".into(),
            uuid: "550e8400-e29b-41d4-a716-446655440000".into(),
            hy2_password: "secret-password".into(),
            enabled: 1,
            created_at: 1_700_000_000,
        }
    }

    #[test]
    fn parses_v26_and_legacy_x25519_outputs() {
        let v26 = "Private key: priv123\nPassword: pub456\nHash32: hash789\n";
        let pair_v26 = parse_x25519_output(v26).unwrap();
        assert_eq!(pair_v26.private_key, "priv123");
        assert_eq!(pair_v26.public_key, "pub456");

        let legacy = "Private key: oldpriv\nPublic key: oldpub\n";
        let pair_old = parse_x25519_output(legacy).unwrap();
        assert_eq!(pair_old.private_key, "oldpriv");
        assert_eq!(pair_old.public_key, "oldpub");
    }

    #[test]
    fn checks_xray_version_for_hysteria2() {
        assert_eq!(
            version_supports_hysteria2("Xray 26.3.27 (Xray, Penetrates Everything.)"),
            Some(true)
        );
        assert_eq!(
            version_supports_hysteria2("Xray 25.12.8 (Xray, Penetrates Everything.)"),
            Some(false)
        );
    }

    #[test]
    fn generates_self_signed_certificate_with_sha256_pin() {
        let tls = generate_self_signed_tls(DEFAULT_HY2_SNI).unwrap();
        assert!(tls.cert_pem.contains("BEGIN CERTIFICATE"));
        assert!(tls.key_pem.contains("BEGIN PRIVATE KEY"));
        assert_eq!(tls.sha256_pin.len(), 64);
    }

    #[test]
    fn builds_valid_multi_protocol_config_json() {
        let protocols = vec![
            ActiveProtocolConfig {
                kind: ProtocolKind::VlessVision,
                port: 443,
                settings: ProtocolSettings::VlessReality {
                    private_key: "priv-v".into(),
                    public_key: "pub-v".into(),
                    short_id: "0123456789abcdef".into(),
                    sni: DEFAULT_REALITY_SNI.into(),
                    dest: format!("{DEFAULT_REALITY_SNI}:443"),
                    xhttp_path: None,
                    grpc_service_name: None,
                },
            },
            ActiveProtocolConfig {
                kind: ProtocolKind::VlessXhttp,
                port: 8443,
                settings: ProtocolSettings::VlessReality {
                    private_key: "priv-x".into(),
                    public_key: "pub-x".into(),
                    short_id: "abcdef0123456789".into(),
                    sni: DEFAULT_REALITY_SNI.into(),
                    dest: format!("{DEFAULT_REALITY_SNI}:443"),
                    xhttp_path: Some("/ray_a1b2c3".into()),
                    grpc_service_name: None,
                },
            },
            ActiveProtocolConfig {
                kind: ProtocolKind::VlessGrpc,
                port: 2053,
                settings: ProtocolSettings::VlessReality {
                    private_key: "priv-g".into(),
                    public_key: "pub-g".into(),
                    short_id: "1122334455667788".into(),
                    sni: DEFAULT_REALITY_SNI.into(),
                    dest: format!("{DEFAULT_REALITY_SNI}:443"),
                    xhttp_path: None,
                    grpc_service_name: Some("svc_abc".into()),
                },
            },
            ActiveProtocolConfig {
                kind: ProtocolKind::Hysteria2,
                port: 443,
                settings: ProtocolSettings::Hysteria2 {
                    sni: DEFAULT_HY2_SNI.into(),
                    cert_path: HY2_CERT_PATH.into(),
                    key_path: HY2_KEY_PATH.into(),
                    cert_sha256: "aa".repeat(32),
                },
            },
            ActiveProtocolConfig {
                kind: ProtocolKind::Trojan,
                port: 8444,
                settings: ProtocolSettings::Trojan {
                    sni: DEFAULT_TROJAN_SNI.into(),
                    cert_path: TROJAN_CERT_PATH.into(),
                    key_path: TROJAN_KEY_PATH.into(),
                    cert_sha256: "bb".repeat(32),
                },
            },
        ];

        let json_str = build_xray_config_json(&protocols, &[sample_client()]).unwrap();
        let parsed: Value = serde_json::from_str(&json_str).unwrap();
        let inbounds = parsed["inbounds"].as_array().unwrap();
        assert_eq!(inbounds.len(), 5);
        assert_eq!(parsed["api"]["listen"], XRAY_API_ADDR);
        assert_eq!(inbounds[2]["streamSettings"]["network"], "grpc");
        assert_eq!(inbounds[4]["protocol"], "trojan");
    }

    #[test]
    fn parses_xray_statsquery_by_client_id() {
        let raw = r#"{
            "stat": [
                { "name": "user>>>iuo-u7-vision>>>traffic>>>uplink", "value": 1024 },
                { "name": "user>>>iuo-u7-hy2>>>traffic>>>uplink", "value": "2048" },
                { "name": "user>>>iuo-u7-vision>>>traffic>>>downlink", "value": 5000 }
            ]
        }"#;
        let stats = parse_xray_statsquery_json(raw);
        let c = stats.get(&7).unwrap();
        assert_eq!(c.uplink_bytes, 3072);
        assert_eq!(c.downlink_bytes, 5000);
    }

    #[test]
    fn staged_config_uses_json_extension_and_explicit_format() {
        assert!(XRAY_NEXT_CONFIG_PATH.ends_with(".json"));
        let cmd = build_test_config_command();
        assert!(cmd.contains("-format json"));
        assert!(cmd.contains(XRAY_NEXT_CONFIG_PATH));
    }
}

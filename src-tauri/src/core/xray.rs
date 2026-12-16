use crate::core::monitor::XRAY_CONFIG_PATH;
use crate::infra::db::VpnClientRecord;
use crate::infra::ssh::{RemoteExecutor, SshError};
use rand::RngCore;
use rand::rngs::OsRng;
use rcgen::generate_simple_self_signed;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::time::Duration;
use thiserror::Error;

pub const XRAY_BIN_PATH: &str = "/usr/local/bin/xray";
pub const XRAY_NEXT_CONFIG_PATH: &str = "/usr/local/etc/xray/config.next.json";
pub const HY2_CERT_PATH: &str = "/usr/local/etc/xray/certs/hy2.crt";
pub const HY2_KEY_PATH: &str = "/usr/local/etc/xray/certs/hy2.key";
pub const DEFAULT_REALITY_SNI: &str = "www.microsoft.com";
pub const DEFAULT_HY2_SNI: &str = "cloudflare-dns.com";
const INSTALL_TIMEOUT: Duration = Duration::from_secs(180);

#[derive(Debug, Error)]
pub enum XrayError {
    #[error("{0}")]
    Ssh(#[from] SshError),
    #[error("не удалось установить Xray-core: {0}")]
    InstallFailed(String),
    #[error("не удалось сгенерировать ключи REALITY: {0}")]
    KeygenFailed(String),
    #[error("не удалось создать TLS-сертификат для Hysteria 2: {0}")]
    CertFailed(String),
    #[error("проверка конфигурации Xray не пройдена: {0}")]
    ValidationFailed(String),
    #[error("не удалось применить конфигурацию Xray: {0}")]
    ApplyFailed(String),
    #[error("ошибка сериализации настроек протокола: {0}")]
    Serde(#[from] serde_json::Error),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ProtocolKind {
    VlessVision,
    VlessXhttp,
    Hysteria2,
}

impl ProtocolKind {
    pub const ALL: [ProtocolKind; 3] = [
        ProtocolKind::VlessVision,
        ProtocolKind::VlessXhttp,
        ProtocolKind::Hysteria2,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::VlessVision => "vless_vision",
            Self::VlessXhttp => "vless_xhttp",
            Self::Hysteria2 => "hysteria2",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "vless_vision" => Some(Self::VlessVision),
            "vless_xhttp" => Some(Self::VlessXhttp),
            "hysteria2" => Some(Self::Hysteria2),
            _ => None,
        }
    }

    pub fn title(self) -> &'static str {
        match self {
            Self::VlessVision => "VLESS REALITY Vision",
            Self::VlessXhttp => "VLESS REALITY XHTTP",
            Self::Hysteria2 => "Hysteria 2",
        }
    }

    pub fn default_port(self) -> u16 {
        match self {
            Self::VlessVision => 443,
            Self::VlessXhttp => 8443,
            Self::Hysteria2 => 443,
        }
    }

    pub fn candidate_ports(self) -> &'static [u16] {
        match self {
            Self::VlessVision => &[443, 2053, 2083, 2087],
            Self::VlessXhttp => &[8443, 2096, 2087, 2053],
            Self::Hysteria2 => &[443, 8443, 2053, 2083, 2096],
        }
    }

    pub fn transport_proto(self) -> &'static str {
        match self {
            Self::VlessVision | Self::VlessXhttp => "tcp",
            Self::Hysteria2 => "udp",
        }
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
        xhttp_path: Option<String>,
    },
    Hysteria2 {
        sni: String,
        cert_path: String,
        key_path: String,
        cert_sha256: String,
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
            "бинарный файл Xray не найден после установки".into(),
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
            "не удалось извлечь пару ключей из вывода xray x25519".into(),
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
                            "email": format!("{}-vision", c.name),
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
                            "email": format!("{}-xhttp", c.name),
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
                            "email": format!("{}-hy2", c.name),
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
            _ => {}
        }
    }

    let config = json!({
        "log": {
            "loglevel": "warning"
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

pub async fn set_tls_key_permissions<E: RemoteExecutor>(executor: &E) -> Result<(), XrayError> {
    let cmd = format!(
        "set -e; XRAY_USER=$(systemctl show -p User --value xray 2>/dev/null | tr -d '[:space:]' || true); if [ -n \"$XRAY_USER\" ] && id \"$XRAY_USER\" >/dev/null 2>&1; then chown \"$XRAY_USER\" {HY2_CERT_PATH} {HY2_KEY_PATH}; chmod 600 {HY2_KEY_PATH}; else chmod 644 {HY2_KEY_PATH}; fi; chmod 644 {HY2_CERT_PATH}"
    );
    let out = executor.exec(&cmd).await?;
    if !out.success() {
        return Err(XrayError::CertFailed(out.stderr.trim().to_string()));
    }
    Ok(())
}

pub async fn remove_hysteria_certs<E: RemoteExecutor>(executor: &E) -> Result<(), XrayError> {
    let cmd = format!("rm -f {HY2_CERT_PATH} {HY2_KEY_PATH}");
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
            id: 1,
            server_id: 1,
            name: "Максим".into(),
            uuid: "550e8400-e29b-41d4-a716-446655440000".into(),
            hy2_password: "secret-hy2-password".into(),
            enabled: 1,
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
        ];

        let json_str = build_xray_config_json(&protocols, &[sample_client()]).unwrap();
        let parsed: Value = serde_json::from_str(&json_str).unwrap();
        let inbounds = parsed["inbounds"].as_array().unwrap();
        assert_eq!(inbounds.len(), 3);
        assert_eq!(
            inbounds[0]["settings"]["clients"][0]["flow"],
            "xtls-rprx-vision"
        );
        assert_eq!(inbounds[1]["settings"]["clients"][0]["flow"], "");
        assert_eq!(inbounds[2]["protocol"], "hysteria");
    }

    #[test]
    fn staged_config_uses_json_extension_and_explicit_format() {
        assert!(XRAY_NEXT_CONFIG_PATH.ends_with(".json"));
        let cmd = build_test_config_command();
        assert!(cmd.contains("-format json"));
        assert!(cmd.contains(XRAY_NEXT_CONFIG_PATH));
    }
}

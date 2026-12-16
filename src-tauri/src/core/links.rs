use crate::core::wireguard::build_wg_client_config;
use crate::core::xray::{
    ActiveProtocolConfig, ProtocolKind, ProtocolSettings, derive_ss2022_client_psk,
};
use crate::infra::db::VpnClientRecord;
use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use serde_json::json;

#[derive(Debug, Clone)]
pub struct ClientLink {
    pub protocol: ProtocolKind,
    pub label: String,
    pub uri: String,
}

#[derive(Debug, Clone)]
pub struct WireGuardClientData {
    pub private_key: String,
    pub ip_address: String,
}

pub fn build_client_links(
    server_name: &str,
    host: &str,
    client: &VpnClientRecord,
    protocols: &[ActiveProtocolConfig],
    wg_client: Option<&WireGuardClientData>,
) -> Vec<ClientLink> {
    let uri_host = format_uri_host(host);
    let mut links = Vec::with_capacity(protocols.len());

    for proto in protocols {
        match (proto.kind, &proto.settings) {
            (
                ProtocolKind::VlessVision,
                ProtocolSettings::VlessReality {
                    public_key,
                    short_id,
                    sni,
                    ..
                },
            ) => {
                let label = format!("{server_name} | {} | Vision", client.name);
                let uri = format!(
                    "vless://{}@{}:{}?encryption=none&flow=xtls-rprx-vision&security=reality&sni={}&fp=chrome&pbk={}&sid={}&type=tcp#{}",
                    client.uuid,
                    uri_host,
                    proto.port,
                    urlencoding::encode(sni),
                    urlencoding::encode(public_key),
                    urlencoding::encode(short_id),
                    urlencoding::encode(&label),
                );
                links.push(ClientLink {
                    protocol: ProtocolKind::VlessVision,
                    label,
                    uri,
                });
            }
            (
                ProtocolKind::VlessXhttp,
                ProtocolSettings::VlessReality {
                    public_key,
                    short_id,
                    sni,
                    xhttp_path,
                    ..
                },
            ) => {
                let label = format!("{server_name} | {} | XHTTP", client.name);
                let path = xhttp_path.as_deref().unwrap_or("/ray");
                let uri = format!(
                    "vless://{}@{}:{}?encryption=none&security=reality&sni={}&fp=chrome&pbk={}&sid={}&type=xhttp&path={}&mode=auto#{}",
                    client.uuid,
                    uri_host,
                    proto.port,
                    urlencoding::encode(sni),
                    urlencoding::encode(public_key),
                    urlencoding::encode(short_id),
                    urlencoding::encode(path),
                    urlencoding::encode(&label),
                );
                links.push(ClientLink {
                    protocol: ProtocolKind::VlessXhttp,
                    label,
                    uri,
                });
            }
            (
                ProtocolKind::VlessGrpc,
                ProtocolSettings::VlessReality {
                    public_key,
                    short_id,
                    sni,
                    grpc_service_name,
                    ..
                },
            ) => {
                let label = format!("{server_name} | {} | gRPC", client.name);
                let service = grpc_service_name.as_deref().unwrap_or("grpc");
                let uri = format!(
                    "vless://{}@{}:{}?encryption=none&security=reality&sni={}&fp=chrome&pbk={}&sid={}&type=grpc&serviceName={}#{}",
                    client.uuid,
                    uri_host,
                    proto.port,
                    urlencoding::encode(sni),
                    urlencoding::encode(public_key),
                    urlencoding::encode(short_id),
                    urlencoding::encode(service),
                    urlencoding::encode(&label),
                );
                links.push(ClientLink {
                    protocol: ProtocolKind::VlessGrpc,
                    label,
                    uri,
                });
            }
            (
                ProtocolKind::Hysteria2,
                ProtocolSettings::Hysteria2 {
                    sni, cert_sha256, ..
                },
            ) => {
                let label = format!("{server_name} | {} | Hysteria2", client.name);
                let uri = format!(
                    "hysteria2://{}@{}:{}?insecure=1&sni={}&alpn=h3&pinSHA256={}#{}",
                    urlencoding::encode(&client.hy2_password),
                    uri_host,
                    proto.port,
                    urlencoding::encode(sni),
                    urlencoding::encode(cert_sha256),
                    urlencoding::encode(&label),
                );
                links.push(ClientLink {
                    protocol: ProtocolKind::Hysteria2,
                    label,
                    uri,
                });
            }
            (
                ProtocolKind::Trojan,
                ProtocolSettings::Trojan {
                    sni, cert_sha256, ..
                },
            ) => {
                let label = format!("{server_name} | {} | Trojan", client.name);
                let uri = format!(
                    "trojan://{}@{}:{}?security=tls&sni={}&allowInsecure=1&pcs={}&type=tcp#{}",
                    urlencoding::encode(&client.hy2_password),
                    uri_host,
                    proto.port,
                    urlencoding::encode(sni),
                    urlencoding::encode(cert_sha256),
                    urlencoding::encode(&label),
                );
                links.push(ClientLink {
                    protocol: ProtocolKind::Trojan,
                    label,
                    uri,
                });
            }
            (
                ProtocolKind::WireGuard,
                ProtocolSettings::WireGuard {
                    server_public_key, ..
                },
            ) => {
                if let Some(wg) = wg_client {
                    let label = format!("{server_name} | {} | WireGuard", client.name);
                    let conf = build_wg_client_config(
                        &wg.private_key,
                        &wg.ip_address,
                        server_public_key,
                        host,
                        proto.port,
                    );
                    links.push(ClientLink {
                        protocol: ProtocolKind::WireGuard,
                        label,
                        uri: conf,
                    });
                }
            }
            (
                ProtocolKind::VlessWs,
                ProtocolSettings::VlessWsTls {
                    sni,
                    ws_path,
                    cert_sha256,
                    ..
                },
            ) => {
                let label = format!("{server_name} | {} | WS TLS", client.name);
                let uri = format!(
                    "vless://{}@{}:{}?encryption=none&security=tls&sni={}&allowInsecure=1&pcs={}&alpn=http%2F1.1&type=ws&path={}#{}",
                    client.uuid,
                    uri_host,
                    proto.port,
                    urlencoding::encode(sni),
                    urlencoding::encode(cert_sha256),
                    urlencoding::encode(ws_path),
                    urlencoding::encode(&label),
                );
                links.push(ClientLink {
                    protocol: ProtocolKind::VlessWs,
                    label,
                    uri,
                });
            }
            (
                ProtocolKind::Shadowsocks2022,
                ProtocolSettings::Shadowsocks2022 { method, server_psk },
            ) => {
                let label = format!("{server_name} | {} | SS2022", client.name);
                let client_psk = derive_ss2022_client_psk(client);
                let userinfo = format!("{method}:{server_psk}:{client_psk}");
                let encoded_userinfo = URL_SAFE_NO_PAD.encode(userinfo.as_bytes());
                let uri = format!(
                    "ss://{}@{}:{}#{}",
                    encoded_userinfo,
                    uri_host,
                    proto.port,
                    urlencoding::encode(&label),
                );
                links.push(ClientLink {
                    protocol: ProtocolKind::Shadowsocks2022,
                    label,
                    uri,
                });
            }
            (ProtocolKind::VmessTls, ProtocolSettings::VmessWsTls { sni, ws_path, .. }) => {
                let label = format!("{server_name} | {} | VMess", client.name);
                let payload = json!({
                    "v": "2",
                    "ps": label,
                    "add": host.trim(),
                    "port": proto.port.to_string(),
                    "id": client.uuid,
                    "aid": "0",
                    "scy": "auto",
                    "net": "ws",
                    "type": "none",
                    "host": sni,
                    "path": ws_path,
                    "tls": "tls",
                    "sni": sni,
                    "alpn": "http/1.1",
                });
                let encoded = STANDARD.encode(payload.to_string().as_bytes());
                let uri = format!("vmess://{encoded}");
                links.push(ClientLink {
                    protocol: ProtocolKind::VmessTls,
                    label,
                    uri,
                });
            }
            _ => {}
        }
    }

    links
}

fn format_uri_host(host: &str) -> String {
    let trimmed = host.trim();
    if trimmed.contains(':') && !trimmed.starts_with('[') {
        format!("[{trimmed}]")
    } else {
        trimmed.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_client() -> VpnClientRecord {
        VpnClientRecord {
            id: 1,
            server_id: 1,
            name: "Max".into(),
            uuid: "550e8400-e29b-41d4-a716-446655440000".into(),
            hy2_password: "hy2-pass-123".into(),
            enabled: 1,
            created_at: 1_700_000_000,
        }
    }

    #[test]
    fn builds_uris_for_all_protocols() {
        let protocols = vec![
            ActiveProtocolConfig {
                kind: ProtocolKind::VlessVision,
                port: 443,
                settings: ProtocolSettings::VlessReality {
                    private_key: "priv".into(),
                    public_key: "pub123".into(),
                    short_id: "0123abcd".into(),
                    sni: "www.microsoft.com".into(),
                    dest: "www.microsoft.com:443".into(),
                    xhttp_path: None,
                    grpc_service_name: None,
                },
            },
            ActiveProtocolConfig {
                kind: ProtocolKind::VlessXhttp,
                port: 8443,
                settings: ProtocolSettings::VlessReality {
                    private_key: "priv".into(),
                    public_key: "pub456".into(),
                    short_id: "abcd0123".into(),
                    sni: "www.microsoft.com".into(),
                    dest: "www.microsoft.com:443".into(),
                    xhttp_path: Some("/ray_7f9a".into()),
                    grpc_service_name: None,
                },
            },
            ActiveProtocolConfig {
                kind: ProtocolKind::VlessGrpc,
                port: 2053,
                settings: ProtocolSettings::VlessReality {
                    private_key: "priv".into(),
                    public_key: "pub789".into(),
                    short_id: "ffff0000".into(),
                    sni: "www.microsoft.com".into(),
                    dest: "www.microsoft.com:443".into(),
                    xhttp_path: None,
                    grpc_service_name: Some("grpc_test".into()),
                },
            },
            ActiveProtocolConfig {
                kind: ProtocolKind::Hysteria2,
                port: 443,
                settings: ProtocolSettings::Hysteria2 {
                    sni: "cloudflare-dns.com".into(),
                    cert_path: "/etc/cert.crt".into(),
                    key_path: "/etc/cert.key".into(),
                    cert_sha256: "deadbeef".into(),
                },
            },
            ActiveProtocolConfig {
                kind: ProtocolKind::Trojan,
                port: 8444,
                settings: ProtocolSettings::Trojan {
                    sni: "www.cloudflare.com".into(),
                    cert_path: "/etc/t.crt".into(),
                    key_path: "/etc/t.key".into(),
                    cert_sha256: "cafebabe".into(),
                },
            },
            ActiveProtocolConfig {
                kind: ProtocolKind::VlessWs,
                port: 2083,
                settings: ProtocolSettings::VlessWsTls {
                    sni: "www.cloudflare.com".into(),
                    ws_path: "/ws_demo".into(),
                    cert_path: "/etc/ws.crt".into(),
                    key_path: "/etc/ws.key".into(),
                    cert_sha256: "112233".into(),
                },
            },
            ActiveProtocolConfig {
                kind: ProtocolKind::Shadowsocks2022,
                port: 8388,
                settings: ProtocolSettings::Shadowsocks2022 {
                    method: "2022-blake3-aes-256-gcm".into(),
                    server_psk: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=".into(),
                },
            },
            ActiveProtocolConfig {
                kind: ProtocolKind::VmessTls,
                port: 2087,
                settings: ProtocolSettings::VmessWsTls {
                    sni: "www.cloudflare.com".into(),
                    ws_path: "/vm_demo".into(),
                    cert_path: "/etc/vm.crt".into(),
                    key_path: "/etc/vm.key".into(),
                    cert_sha256: "445566".into(),
                },
            },
            ActiveProtocolConfig {
                kind: ProtocolKind::WireGuard,
                port: 51820,
                settings: ProtocolSettings::WireGuard {
                    server_private_key: "spriv".into(),
                    server_public_key: "spub".into(),
                },
            },
        ];

        let wg = WireGuardClientData {
            private_key: "cpriv".into(),
            ip_address: "10.66.66.2".into(),
        };

        let links = build_client_links(
            "DE-1",
            "198.51.100.10",
            &sample_client(),
            &protocols,
            Some(&wg),
        );
        assert_eq!(links.len(), 9);
        assert!(links[0].uri.contains("flow=xtls-rprx-vision"));
        assert!(links[1].uri.contains("type=xhttp"));
        assert!(links[2].uri.contains("type=grpc&serviceName=grpc_test"));
        assert!(links[3].uri.contains("pinSHA256=deadbeef"));
        assert!(links[4].uri.contains("trojan://"));
        assert!(links[5].uri.contains("type=ws"));
        assert!(links[6].uri.starts_with("ss://"));
        assert!(links[7].uri.starts_with("vmess://"));
        assert!(links[8].uri.contains("PublicKey = spub"));
    }

    #[test]
    fn brackets_ipv6_host_in_uri() {
        assert_eq!(format_uri_host("2001:db8::1"), "[2001:db8::1]");
        assert_eq!(format_uri_host("[2001:db8::1]"), "[2001:db8::1]");
        assert_eq!(format_uri_host("198.51.100.1"), "198.51.100.1");
    }
}

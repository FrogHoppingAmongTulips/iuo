use crate::core::xray::{ActiveProtocolConfig, ProtocolKind, ProtocolSettings};
use crate::db::VpnClientRecord;
use image::{ImageFormat, Luma};
use qrcode::QrCode;
use std::io::Cursor;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum LinkError {
    #[error("не удалось сформировать QR-код: {0}")]
    QrEncode(String),
    #[error("не удалось сохранить PNG QR-кода: {0}")]
    PngEncode(String),
}

#[derive(Debug, Clone)]
pub struct ClientLink {
    pub protocol: ProtocolKind,
    pub label: String,
    pub uri: String,
}

pub fn build_client_links(
    server_name: &str,
    host: &str,
    client: &VpnClientRecord,
    protocols: &[ActiveProtocolConfig],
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
            _ => {}
        }
    }

    links
}

pub fn render_qr_png(content: &str) -> Result<Vec<u8>, LinkError> {
    if content.trim().is_empty() {
        return Err(LinkError::QrEncode("пустая строка для QR-кода".into()));
    }
    let code =
        QrCode::new(content.as_bytes()).map_err(|err| LinkError::QrEncode(err.to_string()))?;
    let image = code
        .render::<Luma<u8>>()
        .quiet_zone(true)
        .min_dimensions(600, 600)
        .build();

    let mut buffer = Cursor::new(Vec::new());
    image
        .write_to(&mut buffer, ImageFormat::Png)
        .map_err(|err| LinkError::PngEncode(err.to_string()))?;
    Ok(buffer.into_inner())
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
            name: "Максим".into(),
            uuid: "550e8400-e29b-41d4-a716-446655440000".into(),
            hy2_password: "hy2-pass-123".into(),
            enabled: 1,
        }
    }

    #[test]
    fn builds_uris_for_all_three_protocols() {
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
        ];

        let links = build_client_links("DE-1", "198.51.100.10", &sample_client(), &protocols);
        assert_eq!(links.len(), 3);
        assert!(
            links[0]
                .uri
                .starts_with("vless://550e8400-e29b-41d4-a716-446655440000@198.51.100.10:443?")
        );
        assert!(links[0].uri.contains("flow=xtls-rprx-vision"));
        assert!(links[1].uri.contains("type=xhttp"));
        assert!(links[1].uri.contains("path=%2Fray_7f9a"));
        assert!(!links[1].uri.contains("flow="));
        assert!(
            links[2]
                .uri
                .starts_with("hysteria2://hy2-pass-123@198.51.100.10:443?")
        );
        assert!(links[2].uri.contains("insecure=1"));
        assert!(links[2].uri.contains("pinSHA256=deadbeef"));
    }

    #[test]
    fn renders_valid_png_qr_bytes() {
        let png = render_qr_png("vless://test@198.51.100.10:443?security=reality#DE").unwrap();
        assert!(png.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]));
        assert!(png.len() > 200);
    }

    #[test]
    fn rejects_empty_qr_input() {
        assert!(matches!(render_qr_png("  "), Err(LinkError::QrEncode(_))));
    }

    #[test]
    fn brackets_ipv6_host_in_uri() {
        assert_eq!(format_uri_host("2001:db8::1"), "[2001:db8::1]");
        assert_eq!(format_uri_host("[2001:db8::1]"), "[2001:db8::1]");
        assert_eq!(format_uri_host("198.51.100.1"), "198.51.100.1");
    }
}

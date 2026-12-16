use crate::infra::ssh::{RemoteExecutor, SshError};
use std::collections::HashMap;
use std::time::Duration;
use thiserror::Error;

pub const WG_CONFIG_PATH: &str = "/etc/wireguard/wg0.conf";
pub const WG_SUBNET_PREFIX: &str = "10.66.66.";
const WG_INSTALL_TIMEOUT: Duration = Duration::from_secs(180);

#[derive(Debug, Error)]
pub enum WireGuardError {
    #[error("{0}")]
    Ssh(#[from] SshError),
    #[error("Failed to install WireGuard: {0}")]
    InstallFailed(String),
    #[error("Failed to generate WireGuard keys: {0}")]
    KeygenFailed(String),
    #[error("Failed to apply WireGuard config: {0}")]
    ApplyFailed(String),
}

#[derive(Debug, Clone)]
pub struct WgKeyPair {
    pub private_key: String,
    pub public_key: String,
}

#[derive(Debug, Clone)]
pub struct WgPeerConfig {
    pub public_key: String,
    pub ip_address: String,
}

#[derive(Debug, Clone, Default)]
pub struct WgPeerStats {
    pub rx_bytes: i64,
    pub tx_bytes: i64,
    pub latest_handshake: Option<i64>,
}

pub async fn ensure_wireguard_installed<E: RemoteExecutor>(
    executor: &E,
) -> Result<(), WireGuardError> {
    let check = executor
        .exec("command -v wg >/dev/null 2>&1 && echo OK || true")
        .await?;
    if check.stdout.trim() == "OK" {
        return Ok(());
    }

    let cmd = "set -e; export DEBIAN_FRONTEND=noninteractive; apt-get update -qq && apt-get install -y -qq wireguard-tools iproute2 iptables; sysctl -w net.ipv4.ip_forward=1 >/dev/null 2>&1 || true; grep -qxF 'net.ipv4.ip_forward=1' /etc/sysctl.conf || printf 'net.ipv4.ip_forward=1\\n' >> /etc/sysctl.conf";
    let out = executor.exec_with_timeout(cmd, WG_INSTALL_TIMEOUT).await?;
    if !out.success() {
        let detail = if out.stderr.trim().is_empty() {
            out.stdout.trim()
        } else {
            out.stderr.trim()
        };
        return Err(WireGuardError::InstallFailed(detail.to_string()));
    }
    Ok(())
}

pub async fn generate_wg_keypair<E: RemoteExecutor>(
    executor: &E,
) -> Result<WgKeyPair, WireGuardError> {
    let out = executor
        .exec("set -e; PRIV=$(wg genkey); PUB=$(printf '%s' \"$PRIV\" | wg pubkey); printf '%s\\n%s\\n' \"$PRIV\" \"$PUB\"")
        .await?;
    if !out.success() {
        return Err(WireGuardError::KeygenFailed(out.stderr.trim().to_string()));
    }
    let mut lines = out.stdout.lines().map(str::trim).filter(|l| !l.is_empty());
    let private_key = lines
        .next()
        .ok_or_else(|| WireGuardError::KeygenFailed("missing private key".into()))?
        .to_string();
    let public_key = lines
        .next()
        .ok_or_else(|| WireGuardError::KeygenFailed("missing public key".into()))?
        .to_string();
    Ok(WgKeyPair {
        private_key,
        public_key,
    })
}

pub fn allocate_client_ip(existing_ips: &[String]) -> String {
    for octet in 2u16..=254 {
        let candidate = format!("{WG_SUBNET_PREFIX}{octet}");
        if !existing_ips.iter().any(|ip| ip == &candidate) {
            return candidate;
        }
    }
    format!("{WG_SUBNET_PREFIX}254")
}

pub fn build_wg_server_config(
    server_private_key: &str,
    port: u16,
    peers: &[WgPeerConfig],
) -> String {
    let mut conf = format!(
        "[Interface]\nAddress = {WG_SUBNET_PREFIX}1/24\nListenPort = {port}\nPrivateKey = {server_private_key}\nSaveConfig = false\nPostUp = DEV=$(ip route show default | awk '/default/ {{print $5; exit}}'); iptables -A FORWARD -i wg0 -j ACCEPT; iptables -t nat -A POSTROUTING -o \"$DEV\" -j MASQUERADE\nPostDown = DEV=$(ip route show default | awk '/default/ {{print $5; exit}}'); iptables -D FORWARD -i wg0 -j ACCEPT; iptables -t nat -D POSTROUTING -o \"$DEV\" -j MASQUERADE\n"
    );
    for peer in peers {
        conf.push_str(&format!(
            "\n[Peer]\nPublicKey = {}\nAllowedIPs = {}/32\n",
            peer.public_key, peer.ip_address
        ));
    }
    conf
}

pub fn build_wg_client_config(
    client_private_key: &str,
    client_ip: &str,
    server_public_key: &str,
    server_host: &str,
    port: u16,
) -> String {
    let endpoint_host = if server_host.contains(':') && !server_host.starts_with('[') {
        format!("[{server_host}]")
    } else {
        server_host.to_string()
    };
    format!(
        "[Interface]\nPrivateKey = {client_private_key}\nAddress = {client_ip}/32\nDNS = 1.1.1.1, 8.8.8.8\nMTU = 1420\n\n[Peer]\nPublicKey = {server_public_key}\nEndpoint = {endpoint_host}:{port}\nAllowedIPs = 0.0.0.0/0\nPersistentKeepalive = 25\n"
    )
}

pub async fn apply_wireguard_config<E: RemoteExecutor>(
    executor: &E,
    config_text: &str,
) -> Result<(), WireGuardError> {
    executor
        .write_file_atomic(WG_CONFIG_PATH, config_text.as_bytes(), "600")
        .await?;
    let cmd = "set -e; sysctl -w net.ipv4.ip_forward=1 >/dev/null 2>&1 || true; systemctl enable wg-quick@wg0 >/dev/null 2>&1 || true; systemctl restart wg-quick@wg0 || (wg-quick down wg0 2>/dev/null || true; wg-quick up wg0)";
    let out = executor.exec(cmd).await?;
    if !out.success() {
        let detail = if out.stderr.trim().is_empty() {
            out.stdout.trim()
        } else {
            out.stderr.trim()
        };
        return Err(WireGuardError::ApplyFailed(detail.to_string()));
    }
    Ok(())
}

pub async fn remove_wireguard<E: RemoteExecutor>(executor: &E) -> Result<(), WireGuardError> {
    let cmd = "systemctl stop wg-quick@wg0 2>/dev/null || wg-quick down wg0 2>/dev/null || true; systemctl disable wg-quick@wg0 2>/dev/null || true; rm -f /etc/wireguard/wg0.conf";
    let out = executor.exec(cmd).await?;
    if !out.success() {
        return Err(WireGuardError::ApplyFailed(out.stderr.trim().to_string()));
    }
    Ok(())
}

pub async fn query_wg_peer_stats<E: RemoteExecutor>(executor: &E) -> HashMap<String, WgPeerStats> {
    let Ok(out) = executor.exec("wg show wg0 dump 2>/dev/null || true").await else {
        return HashMap::new();
    };
    parse_wg_dump(&out.stdout)
}

pub fn parse_wg_dump(raw: &str) -> HashMap<String, WgPeerStats> {
    let mut map = HashMap::new();
    for (idx, line) in raw.lines().enumerate() {
        if idx == 0 {
            continue;
        }
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 7 {
            continue;
        }
        let pub_key = cols[0].trim().to_string();
        let handshake = cols[4].trim().parse::<i64>().ok().filter(|&v| v > 0);
        let rx = cols[5].trim().parse::<i64>().unwrap_or(0);
        let tx = cols[6].trim().parse::<i64>().unwrap_or(0);
        map.insert(
            pub_key,
            WgPeerStats {
                rx_bytes: rx,
                tx_bytes: tx,
                latest_handshake: handshake,
            },
        );
    }
    map
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allocates_next_free_wireguard_ip() {
        let used = vec!["10.66.66.2".to_string(), "10.66.66.3".to_string()];
        assert_eq!(allocate_client_ip(&used), "10.66.66.4");
    }

    #[test]
    fn builds_valid_server_and_client_wireguard_configs() {
        let srv = build_wg_server_config(
            "srv-priv",
            51820,
            &[WgPeerConfig {
                public_key: "cli-pub".into(),
                ip_address: "10.66.66.2".into(),
            }],
        );
        assert!(srv.contains("ListenPort = 51820"));
        assert!(srv.contains("AllowedIPs = 10.66.66.2/32"));

        let cli =
            build_wg_client_config("cli-priv", "10.66.66.2", "srv-pub", "198.51.100.1", 51820);
        assert!(cli.contains("PrivateKey = cli-priv"));
        assert!(cli.contains("Endpoint = 198.51.100.1:51820"));
    }

    #[test]
    fn parses_wg_dump_peer_traffic_and_handshake() {
        let dump = "srvpriv\tsrvpub\t51820\toff\npeerpub1\t(none)\t1.2.3.4:55\t10.66.66.2/32\t1700000000\t12345\t67890\t25\n";
        let stats = parse_wg_dump(dump);
        let peer = stats.get("peerpub1").unwrap();
        assert_eq!(peer.rx_bytes, 12345);
        assert_eq!(peer.tx_bytes, 67890);
        assert_eq!(peer.latest_handshake, Some(1_700_000_000));
    }
}

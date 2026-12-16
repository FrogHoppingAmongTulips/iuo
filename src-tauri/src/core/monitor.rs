use crate::infra::ssh::{RemoteExecutor, SshError};
use thiserror::Error;

pub const XRAY_CONFIG_PATH: &str = "/usr/local/etc/xray/config.json";

#[derive(Debug, Error)]
pub enum MonitorError {
    #[error("{0}")]
    Ssh(#[from] SshError),
    #[error("Xray configuration validation failed: {0}")]
    InvalidXrayConfig(String),
    #[error("Failed to restart Xray: {0}")]
    RestartFailed(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ServiceStatus {
    Active,
    Inactive,
    Failed,
    NotInstalled,
    Unknown(String),
}

impl ServiceStatus {
    pub fn label(&self) -> String {
        match self {
            Self::Active => "active".to_string(),
            Self::Inactive => "inactive".to_string(),
            Self::Failed => "failed".to_string(),
            Self::NotInstalled => "not installed".to_string(),
            Self::Unknown(raw) => raw.clone(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ListeningPort {
    pub protocol: String,
    pub address: String,
    pub port: u16,
    pub process: String,
}

const PORTS_SCRIPT: &str = "ss -tulnpH 2>/dev/null || (ss -tulnp 2>/dev/null | tail -n +2) || true";

pub async fn list_listening_ports<E: RemoteExecutor>(
    executor: &E,
) -> Result<Vec<ListeningPort>, MonitorError> {
    let output = executor.exec(PORTS_SCRIPT).await?;
    Ok(parse_ss_output(&output.stdout))
}

pub async fn restart_xray<E: RemoteExecutor>(executor: &E) -> Result<ServiceStatus, MonitorError> {
    let check_cmd = format!(
        "XRAY_BIN=$(command -v xray || echo /usr/local/bin/xray); if [ ! -x \"$XRAY_BIN\" ]; then echo '__NOT_INSTALLED__'; exit 0; fi; if [ -f {XRAY_CONFIG_PATH} ]; then \"$XRAY_BIN\" run -test -format json -config {XRAY_CONFIG_PATH}; fi"
    );
    let check_out = executor.exec(&check_cmd).await?;
    if check_out.stdout.contains("__NOT_INSTALLED__") {
        return Ok(ServiceStatus::NotInstalled);
    }
    if !check_out.success() {
        let details = if check_out.stderr.trim().is_empty() {
            check_out.stdout.trim()
        } else {
            check_out.stderr.trim()
        };
        return Err(MonitorError::InvalidXrayConfig(details.to_string()));
    }

    let restart_out = executor
        .exec("systemctl restart xray && systemctl is-active xray")
        .await?;
    if !restart_out.success() {
        let details = if restart_out.stderr.trim().is_empty() {
            restart_out.stdout.trim()
        } else {
            restart_out.stderr.trim()
        };
        return Err(MonitorError::RestartFailed(details.to_string()));
    }

    Ok(parse_service_status(restart_out.stdout.trim()))
}

pub fn parse_ss_output(raw: &str) -> Vec<ListeningPort> {
    let mut ports = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with("Netid") {
            continue;
        }
        let cols: Vec<&str> = trimmed.split_whitespace().collect();
        if cols.len() < 5 {
            continue;
        }
        let protocol = cols[0].to_lowercase();
        if !protocol.starts_with("tcp") && !protocol.starts_with("udp") {
            continue;
        }
        let local = cols[4];
        let Some((addr, port)) = split_host_port(local) else {
            continue;
        };
        let process = cols
            .get(6)
            .map(|proc_col| extract_process_name(proc_col))
            .unwrap_or_else(|| "—".to_string());
        let entry = ListeningPort {
            protocol,
            address: addr,
            port,
            process,
        };
        if !ports.contains(&entry) {
            ports.push(entry);
        }
    }
    ports.sort_by(|a, b| {
        a.port
            .cmp(&b.port)
            .then_with(|| a.protocol.cmp(&b.protocol))
    });
    ports
}

pub fn find_port_conflicts<'a>(
    ports: &'a [ListeningPort],
    target_port: u16,
    proto_prefix: &str,
) -> Vec<&'a ListeningPort> {
    ports
        .iter()
        .filter(|item| item.port == target_port && item.protocol.starts_with(proto_prefix))
        .collect()
}

pub fn format_bytes(bytes: u64) -> String {
    const KB: f64 = 1024.0;
    const MB: f64 = KB * 1024.0;
    const GB: f64 = MB * 1024.0;
    const TB: f64 = GB * 1024.0;
    let b = bytes as f64;
    if b >= TB {
        format!("{:.2} TB", b / TB)
    } else if b >= GB {
        format!("{:.2} GB", b / GB)
    } else if b >= MB {
        format!("{:.1} MB", b / MB)
    } else if b >= KB {
        format!("{:.0} KB", b / KB)
    } else {
        format!("{bytes} B")
    }
}

fn parse_service_status(raw: &str) -> ServiceStatus {
    match raw.trim() {
        "active" => ServiceStatus::Active,
        "inactive" | "deactivating" => ServiceStatus::Inactive,
        "failed" => ServiceStatus::Failed,
        "not-installed" | "" => ServiceStatus::NotInstalled,
        other => ServiceStatus::Unknown(other.to_string()),
    }
}

fn split_host_port(local: &str) -> Option<(String, u16)> {
    let (addr, port_str) = local.rsplit_once(':')?;
    let port = port_str.parse::<u16>().ok()?;
    Some((addr.to_string(), port))
}

fn extract_process_name(proc_col: &str) -> String {
    if let Some(start) = proc_col.find("((\"") {
        let rest = &proc_col[start + 3..];
        if let Some(end) = rest.find('"') {
            return rest[..end].to_string();
        }
    }
    proc_col.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::infra::ssh::CommandOutput;
    use std::sync::Mutex;
    use std::time::Duration;

    struct MockExecutor {
        responses: Mutex<Vec<CommandOutput>>,
    }

    impl MockExecutor {
        fn new(responses: Vec<CommandOutput>) -> Self {
            Self {
                responses: Mutex::new(responses),
            }
        }
    }

    impl RemoteExecutor for MockExecutor {
        async fn exec_with_timeout(
            &self,
            _command: &str,
            _command_timeout: Duration,
        ) -> Result<CommandOutput, SshError> {
            let mut guard = self.responses.lock().unwrap();
            if guard.is_empty() {
                return Ok(CommandOutput {
                    stdout: String::new(),
                    stderr: String::new(),
                    exit_code: 0,
                });
            }
            Ok(guard.remove(0))
        }
    }

    #[test]
    fn formats_byte_sizes_human_readably() {
        assert_eq!(format_bytes(512), "512 B");
        assert_eq!(format_bytes(2048), "2 KB");
        assert_eq!(format_bytes(5 * 1024 * 1024), "5.0 MB");
        assert_eq!(format_bytes(2 * 1024 * 1024 * 1024), "2.00 GB");
    }

    #[test]
    fn parses_ss_listening_ports_and_finds_conflicts() {
        let ss_out = "\
Netid State  Recv-Q Send-Q Local Address:Port Peer Address:Port Process
tcp   LISTEN 0      128    0.0.0.0:22         0.0.0.0:*         users:((\"sshd\",pid=812,fd=3))
tcp   LISTEN 0      4096   *:443              *:*               users:((\"xray\",pid=1234,fd=7))
udp   UNCONN 0      0      *:8443             *:*               users:((\"xray\",pid=1234,fd=9))
";
        let ports = parse_ss_output(ss_out);
        assert_eq!(ports.len(), 3);
        assert_eq!(ports[0].port, 22);
        assert_eq!(ports[1].process, "xray");
        assert_eq!(find_port_conflicts(&ports, 443, "tcp").len(), 1);
        assert!(find_port_conflicts(&ports, 443, "udp").is_empty());
    }

    #[tokio::test]
    async fn restart_xray_blocks_on_invalid_config() {
        let exec = MockExecutor::new(vec![CommandOutput {
            stdout: String::new(),
            stderr: "Failed to read config: syntax error".into(),
            exit_code: 1,
        }]);
        let err = restart_xray(&exec).await.unwrap_err();
        assert!(matches!(err, MonitorError::InvalidXrayConfig(_)));
    }

    #[tokio::test]
    async fn restart_xray_succeeds_after_validation() {
        let exec = MockExecutor::new(vec![
            CommandOutput {
                stdout: "Configuration OK.".into(),
                stderr: String::new(),
                exit_code: 0,
            },
            CommandOutput {
                stdout: "active\n".into(),
                stderr: String::new(),
                exit_code: 0,
            },
        ]);
        let status = restart_xray(&exec).await.unwrap();
        assert_eq!(status, ServiceStatus::Active);
    }
}

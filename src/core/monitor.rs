use crate::ssh::{RemoteExecutor, SshError};
use thiserror::Error;

pub const XRAY_CONFIG_PATH: &str = "/usr/local/etc/xray/config.json";

#[derive(Debug, Error)]
pub enum MonitorError {
    #[error("{0}")]
    Ssh(#[from] SshError),
    #[error("не удалось разобрать данные сервера: {0}")]
    Parse(String),
    #[error("проверка конфигурации Xray завершилась ошибкой: {0}")]
    InvalidXrayConfig(String),
    #[error("не удалось перезапустить Xray: {0}")]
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
            Self::Active => "работает".to_string(),
            Self::Inactive => "остановлен".to_string(),
            Self::Failed => "ошибка запуска".to_string(),
            Self::NotInstalled => "не установлен".to_string(),
            Self::Unknown(raw) => raw.clone(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct ServerMetrics {
    pub hostname: String,
    pub uptime_seconds: u64,
    pub load_avg_1m: f64,
    pub load_avg_5m: f64,
    pub load_avg_15m: f64,
    pub cpu_cores: u32,
    pub cpu_usage_percent: f64,
    pub ram_used_mb: u64,
    pub ram_total_mb: u64,
    pub disk_used_gb: f64,
    pub disk_total_gb: f64,
    pub disk_usage_percent: u8,
    pub net_rx_bytes: u64,
    pub net_tx_bytes: u64,
    pub xray_status: ServiceStatus,
    pub xray_version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ListeningPort {
    pub protocol: String,
    pub address: String,
    pub port: u16,
    pub process: String,
}

const METRICS_SCRIPT: &str = r#"
printf '__HOST__\n'
hostname 2>/dev/null || printf 'unknown\n'
printf '__UPTIME__\n'
awk '{print int($1)}' /proc/uptime 2>/dev/null || printf '0\n'
printf '__LOAD__\n'
awk '{print $1, $2, $3}' /proc/loadavg 2>/dev/null || printf '0 0 0\n'
printf '__CORES__\n'
nproc 2>/dev/null || printf '1\n'
printf '__STAT1__\n'
head -n1 /proc/stat 2>/dev/null || printf '\n'
sleep 0.25
printf '__STAT2__\n'
head -n1 /proc/stat 2>/dev/null || printf '\n'
printf '__MEM__\n'
free -m 2>/dev/null | awk '/^Mem:/ {print $2, $3}' || printf '0 0\n'
printf '__DISK__\n'
df -kP / 2>/dev/null | awk 'NR==2 {print $2, $3, $5}' || printf '0 0 0%\n'
printf '__NET__\n'
awk 'NR>2 {gsub(":", " "); if ($1 != "lo") {rx+=$2; tx+=$10}} END {printf "%.0f %.0f\n", rx, tx}' /proc/net/dev 2>/dev/null || printf '0 0\n'
printf '__XRAY_STATE__\n'
if command -v xray >/dev/null 2>&1 || [ -x /usr/local/bin/xray ]; then
  systemctl is-active xray 2>/dev/null || true
else
  printf 'not-installed\n'
fi
printf '__XRAY_VER__\n'
if [ -x /usr/local/bin/xray ]; then
  /usr/local/bin/xray version 2>/dev/null | head -n1 || true
elif command -v xray >/dev/null 2>&1; then
  xray version 2>/dev/null | head -n1 || true
fi
"#;

const PORTS_SCRIPT: &str = "ss -tulnpH 2>/dev/null || (ss -tulnp 2>/dev/null | tail -n +2) || true";

pub async fn collect_metrics<E: RemoteExecutor>(
    executor: &E,
) -> Result<ServerMetrics, MonitorError> {
    let output = executor.exec(METRICS_SCRIPT).await?;
    parse_metrics_output(&output.stdout)
}

pub async fn list_listening_ports<E: RemoteExecutor>(
    executor: &E,
) -> Result<Vec<ListeningPort>, MonitorError> {
    let output = executor.exec(PORTS_SCRIPT).await?;
    Ok(parse_ss_output(&output.stdout))
}

pub async fn restart_xray<E: RemoteExecutor>(executor: &E) -> Result<ServiceStatus, MonitorError> {
    let check_cmd = format!(
        "XRAY_BIN=$(command -v xray || echo /usr/local/bin/xray); if [ ! -x \"$XRAY_BIN\" ]; then echo '__NOT_INSTALLED__'; exit 0; fi; if [ -f {XRAY_CONFIG_PATH} ]; then \"$XRAY_BIN\" run -test -config {XRAY_CONFIG_PATH}; fi"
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

pub fn parse_metrics_output(raw: &str) -> Result<ServerMetrics, MonitorError> {
    if raw.trim().is_empty() {
        return Err(MonitorError::Parse("пустой ответ от сервера".into()));
    }

    let hostname = extract_section(raw, "__HOST__").unwrap_or_else(|| "unknown".into());
    let uptime_seconds = extract_section(raw, "__UPTIME__")
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0);

    let (load_avg_1m, load_avg_5m, load_avg_15m) = extract_section(raw, "__LOAD__")
        .map(|line| {
            let mut parts = line.split_whitespace();
            let l1 = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0.0);
            let l5 = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0.0);
            let l15 = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0.0);
            (l1, l5, l15)
        })
        .unwrap_or((0.0, 0.0, 0.0));

    let cpu_cores = extract_section(raw, "__CORES__")
        .and_then(|v| v.parse::<u32>().ok())
        .filter(|&c| c > 0)
        .unwrap_or(1);

    let cpu_usage_percent = match (
        extract_section(raw, "__STAT1__").and_then(|s| parse_cpu_stat(&s)),
        extract_section(raw, "__STAT2__").and_then(|s| parse_cpu_stat(&s)),
    ) {
        (Some(s1), Some(s2)) => compute_cpu_usage(s1, s2),
        _ => 0.0,
    };

    let (ram_total_mb, ram_used_mb) = extract_section(raw, "__MEM__")
        .map(|line| {
            let mut parts = line.split_whitespace();
            let total = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
            let used = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
            (total, used)
        })
        .unwrap_or((0, 0));

    let (disk_total_gb, disk_used_gb, disk_usage_percent) = extract_section(raw, "__DISK__")
        .map(|line| {
            let mut parts = line.split_whitespace();
            let total_kb = parts
                .next()
                .and_then(|v| v.parse::<f64>().ok())
                .unwrap_or(0.0);
            let used_kb = parts
                .next()
                .and_then(|v| v.parse::<f64>().ok())
                .unwrap_or(0.0);
            let pct = parts
                .next()
                .and_then(|v| v.trim_end_matches('%').parse::<u8>().ok())
                .unwrap_or(0);
            (total_kb / 1_048_576.0, used_kb / 1_048_576.0, pct)
        })
        .unwrap_or((0.0, 0.0, 0));

    let (net_rx_bytes, net_tx_bytes) = extract_section(raw, "__NET__")
        .map(|line| {
            let mut parts = line.split_whitespace();
            let rx = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
            let tx = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
            (rx, tx)
        })
        .unwrap_or((0, 0));

    let xray_status = extract_section(raw, "__XRAY_STATE__")
        .map(|v| parse_service_status(&v))
        .unwrap_or(ServiceStatus::NotInstalled);

    let xray_version = extract_section(raw, "__XRAY_VER__")
        .filter(|v| !v.is_empty())
        .map(|line| parse_xray_version_line(&line));

    Ok(ServerMetrics {
        hostname,
        uptime_seconds,
        load_avg_1m,
        load_avg_5m,
        load_avg_15m,
        cpu_cores,
        cpu_usage_percent,
        ram_used_mb,
        ram_total_mb,
        disk_used_gb,
        disk_total_gb,
        disk_usage_percent,
        net_rx_bytes,
        net_tx_bytes,
        xray_status,
        xray_version,
    })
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

pub fn format_uptime(seconds: u64) -> String {
    let days = seconds / 86_400;
    let hours = (seconds % 86_400) / 3_600;
    let minutes = (seconds % 3_600) / 60;
    if days > 0 {
        format!("{days} д {hours} ч {minutes} м")
    } else if hours > 0 {
        format!("{hours} ч {minutes} м")
    } else {
        format!("{minutes} м")
    }
}

pub fn format_bytes(bytes: u64) -> String {
    const KB: f64 = 1024.0;
    const MB: f64 = KB * 1024.0;
    const GB: f64 = MB * 1024.0;
    const TB: f64 = GB * 1024.0;
    let b = bytes as f64;
    if b >= TB {
        format!("{:.2} ТБ", b / TB)
    } else if b >= GB {
        format!("{:.2} ГБ", b / GB)
    } else if b >= MB {
        format!("{:.1} МБ", b / MB)
    } else if b >= KB {
        format!("{:.0} КБ", b / KB)
    } else {
        format!("{bytes} Б")
    }
}

pub fn format_metrics_summary(
    server_name: &str,
    host: &str,
    metrics: &ServerMetrics,
    active_protocols: usize,
    clients_count: usize,
) -> String {
    let ram_pct = metrics
        .ram_used_mb
        .saturating_mul(100)
        .checked_div(metrics.ram_total_mb)
        .unwrap_or(0);
    let xray_line = match &metrics.xray_version {
        Some(ver) => format!("{} ({ver})", metrics.xray_status.label()),
        None => metrics.xray_status.label(),
    };

    format!(
        "Сервер: {server_name} ({host})\nХост: {}\nАптайм: {}\n\nCPU: {:.1}% ({} ядер, load {:.2} / {:.2} / {:.2})\nRAM: {} / {} МБ ({}%)\nДиск (/): {:.1} / {:.1} ГБ ({}%)\nСеть: ↓ {} / ↑ {}\n\nXray: {}\nАктивных протоколов: {}\nКлиентов: {}",
        metrics.hostname,
        format_uptime(metrics.uptime_seconds),
        metrics.cpu_usage_percent,
        metrics.cpu_cores,
        metrics.load_avg_1m,
        metrics.load_avg_5m,
        metrics.load_avg_15m,
        metrics.ram_used_mb,
        metrics.ram_total_mb,
        ram_pct,
        metrics.disk_used_gb,
        metrics.disk_total_gb,
        metrics.disk_usage_percent,
        format_bytes(metrics.net_rx_bytes),
        format_bytes(metrics.net_tx_bytes),
        xray_line,
        active_protocols,
        clients_count,
    )
}

fn extract_section(raw: &str, marker: &str) -> Option<String> {
    let mut lines = raw.lines();
    while let Some(line) = lines.next() {
        if line.trim() == marker {
            if let Some(value_line) = lines.next() {
                let trimmed = value_line.trim();
                if trimmed.starts_with("__") && trimmed.ends_with("__") {
                    return Some(String::new());
                }
                return Some(trimmed.to_string());
            }
            return Some(String::new());
        }
    }
    None
}

fn parse_cpu_stat(line: &str) -> Option<(u64, u64)> {
    let mut parts = line.split_whitespace();
    if parts.next()? != "cpu" {
        return None;
    }
    let nums: Vec<u64> = parts.filter_map(|p| p.parse::<u64>().ok()).collect();
    if nums.len() < 4 {
        return None;
    }
    let idle = nums[3] + nums.get(4).copied().unwrap_or(0);
    let total: u64 = nums.iter().sum();
    Some((idle, total))
}

fn compute_cpu_usage(s1: (u64, u64), s2: (u64, u64)) -> f64 {
    let total_delta = s2.1.saturating_sub(s1.1);
    let idle_delta = s2.0.saturating_sub(s1.0);
    if total_delta == 0 {
        return 0.0;
    }
    let busy = total_delta.saturating_sub(idle_delta) as f64;
    ((busy / total_delta as f64) * 100.0).clamp(0.0, 100.0)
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

fn parse_xray_version_line(line: &str) -> String {
    let parts: Vec<&str> = line.split_whitespace().collect();
    if parts.len() >= 2 && parts[0].eq_ignore_ascii_case("xray") {
        format!("v{}", parts[1].trim_start_matches('v'))
    } else {
        line.trim().to_string()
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
    use crate::ssh::CommandOutput;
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
    fn parses_realistic_linux_metrics() {
        let sample = "\
__HOST__
vps-de-1
__UPTIME__
270420
__LOAD__
0.15 0.22 0.19
__CORES__
2
__STAT1__
cpu  1000 0 500 8500 0 0 0 0 0 0
__STAT2__
cpu  1050 0 550 8900 0 0 0 0 0 0
__MEM__
2048 512
__DISK__
41943040 10485760 25%
__NET__
2147483648 1073741824
__XRAY_STATE__
active
__XRAY_VER__
Xray 26.5.1 (Xray, Penetrates Everything.)
";
        let m = parse_metrics_output(sample).unwrap();
        assert_eq!(m.hostname, "vps-de-1");
        assert_eq!(m.uptime_seconds, 270420);
        assert_eq!(m.cpu_cores, 2);
        assert!((m.cpu_usage_percent - 20.0).abs() < 0.01);
        assert_eq!(m.ram_total_mb, 2048);
        assert_eq!(m.ram_used_mb, 512);
        assert_eq!(m.disk_usage_percent, 25);
        assert_eq!(m.xray_status, ServiceStatus::Active);
        assert_eq!(m.xray_version.as_deref(), Some("v26.5.1"));

        let summary = format_metrics_summary("DE-1", "198.51.100.10", &m, 2, 3);
        assert!(summary.contains("3 д 3 ч 7 м"));
        assert!(summary.contains("работает (v26.5.1)"));
        assert!(summary.contains("2.00 ГБ"));
    }

    #[test]
    fn rejects_empty_metrics_output() {
        assert!(matches!(
            parse_metrics_output("   "),
            Err(MonitorError::Parse(_))
        ));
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
        assert_eq!(ports[0].process, "sshd");
        assert_eq!(ports[1].port, 443);
        assert_eq!(ports[1].process, "xray");
        assert_eq!(ports[2].port, 8443);
        assert_eq!(ports[2].protocol, "udp");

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

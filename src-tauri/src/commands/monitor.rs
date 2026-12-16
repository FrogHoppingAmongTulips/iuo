use crate::commands::servers::ServerDto;
use crate::core::AppCore;
use crate::core::monitor::{ListeningPort, format_bytes, format_uptime};
use crate::error::AppError;
use serde::Serialize;
use tauri::State;

#[derive(Serialize)]
pub struct SummaryResponse {
    pub server: ServerDto,
    pub hostname: String,
    pub uptime_seconds: u64,
    pub uptime_label: String,
    pub load_avg: [f64; 3],
    pub cpu_cores: u32,
    pub cpu_usage_percent: f64,
    pub ram_used_mb: u64,
    pub ram_total_mb: u64,
    pub ram_usage_percent: u64,
    pub disk_used_gb: f64,
    pub disk_total_gb: f64,
    pub disk_usage_percent: u8,
    pub net_rx_label: String,
    pub net_tx_label: String,
    pub xray_status: String,
    pub xray_version: Option<String>,
    pub active_protocols: usize,
    pub clients_count: usize,
}

#[derive(Serialize)]
pub struct PortItemDto {
    pub protocol: String,
    pub address: String,
    pub port: u16,
    pub process: String,
}

impl From<ListeningPort> for PortItemDto {
    fn from(p: ListeningPort) -> Self {
        Self {
            protocol: p.protocol.to_uppercase(),
            address: p.address,
            port: p.port,
            process: p.process,
        }
    }
}

#[derive(Serialize)]
pub struct ProtocolPortCheckDto {
    pub id: String,
    pub title: String,
    pub transport: String,
    pub port: u16,
    pub listening: bool,
}

#[derive(Serialize)]
pub struct PortsResponse {
    pub checks: Vec<ProtocolPortCheckDto>,
    pub ports: Vec<PortItemDto>,
}

#[derive(Serialize)]
pub struct RestartResponse {
    pub status: String,
}

#[tauri::command]
pub async fn get_server_summary(
    core: State<'_, AppCore>,
    server_id: i64,
) -> Result<SummaryResponse, AppError> {
    let summary = core.collect_server_summary(server_id).await?;
    let m = summary.metrics;
    let ram_pct = m
        .ram_used_mb
        .saturating_mul(100)
        .checked_div(m.ram_total_mb)
        .unwrap_or(0);

    Ok(SummaryResponse {
        server: ServerDto::from(summary.server),
        hostname: m.hostname,
        uptime_seconds: m.uptime_seconds,
        uptime_label: format_uptime(m.uptime_seconds),
        load_avg: [m.load_avg_1m, m.load_avg_5m, m.load_avg_15m],
        cpu_cores: m.cpu_cores,
        cpu_usage_percent: m.cpu_usage_percent,
        ram_used_mb: m.ram_used_mb,
        ram_total_mb: m.ram_total_mb,
        ram_usage_percent: ram_pct,
        disk_used_gb: m.disk_used_gb,
        disk_total_gb: m.disk_total_gb,
        disk_usage_percent: m.disk_usage_percent,
        net_rx_label: format_bytes(m.net_rx_bytes),
        net_tx_label: format_bytes(m.net_tx_bytes),
        xray_status: m.xray_status.label(),
        xray_version: m.xray_version,
        active_protocols: summary.active_protocols,
        clients_count: summary.clients_count,
    })
}

#[tauri::command]
pub async fn get_server_ports(
    core: State<'_, AppCore>,
    server_id: i64,
) -> Result<PortsResponse, AppError> {
    let (_server, ports, protocols) = core.check_server_ports(server_id).await?;
    let checks = protocols
        .into_iter()
        .filter(|p| p.enabled)
        .map(|proto| {
            let listening = ports.iter().any(|item| {
                item.port == proto.port && item.protocol.starts_with(proto.kind.transport_proto())
            });
            ProtocolPortCheckDto {
                id: proto.kind.as_str().to_string(),
                title: proto.kind.title().to_string(),
                transport: proto.kind.transport_proto().to_uppercase(),
                port: proto.port,
                listening,
            }
        })
        .collect();

    Ok(PortsResponse {
        checks,
        ports: ports.into_iter().map(PortItemDto::from).collect(),
    })
}

#[tauri::command]
pub async fn restart_server_xray(
    core: State<'_, AppCore>,
    server_id: i64,
) -> Result<RestartResponse, AppError> {
    let status = core.restart_server_xray(server_id).await?;
    Ok(RestartResponse {
        status: status.label(),
    })
}

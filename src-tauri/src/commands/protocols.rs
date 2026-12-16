use crate::core::vpn::VpnManager;
use crate::core::xray::ProtocolKind;
use crate::core::{AppCore, ProtocolStatusView};
use crate::error::AppError;
use serde::Serialize;
use tauri::State;

#[derive(Serialize)]
pub struct ProtocolDto {
    pub id: String,
    pub title: String,
    pub transport: String,
    pub port: u16,
    pub enabled: bool,
}

impl From<ProtocolStatusView> for ProtocolDto {
    fn from(p: ProtocolStatusView) -> Self {
        Self {
            id: p.kind.as_str().to_string(),
            title: p.kind.title().to_string(),
            transport: p.kind.transport_proto().to_uppercase(),
            port: p.port,
            enabled: p.enabled,
        }
    }
}

#[derive(Serialize)]
pub struct ToggleProtocolResponse {
    pub enabled: bool,
    pub protocols: Vec<ProtocolDto>,
}

#[tauri::command]
pub async fn list_server_protocols(
    core: State<'_, AppCore>,
    server_id: i64,
) -> Result<Vec<ProtocolDto>, AppError> {
    let _ = core.get_server(server_id).await?;
    let protocols = core
        .list_server_protocols(server_id)
        .await?
        .into_iter()
        .map(ProtocolDto::from)
        .collect();
    Ok(protocols)
}

#[tauri::command]
pub async fn toggle_server_protocol(
    core: State<'_, AppCore>,
    server_id: i64,
    kind: String,
) -> Result<ToggleProtocolResponse, AppError> {
    let parsed = ProtocolKind::parse(&kind).ok_or_else(|| AppError::from("Unknown protocol"))?;
    let enabled = core.toggle_protocol(server_id, parsed).await?;
    let protocols = core
        .list_server_protocols(server_id)
        .await?
        .into_iter()
        .map(ProtocolDto::from)
        .collect();
    Ok(ToggleProtocolResponse { enabled, protocols })
}

#[tauri::command]
pub async fn install_server_protocol(
    core: State<'_, AppCore>,
    server_id: i64,
    kind: String,
) -> Result<Vec<ProtocolDto>, AppError> {
    let parsed = ProtocolKind::parse(&kind).ok_or_else(|| AppError::from("Unknown protocol"))?;
    core.install_protocol(server_id, parsed).await?;
    let protocols = core
        .list_server_protocols(server_id)
        .await?
        .into_iter()
        .map(ProtocolDto::from)
        .collect();
    Ok(protocols)
}

#[tauri::command]
pub async fn remove_server_protocol(
    core: State<'_, AppCore>,
    vpn: State<'_, VpnManager>,
    server_id: i64,
    kind: String,
) -> Result<Vec<ProtocolDto>, AppError> {
    let parsed = ProtocolKind::parse(&kind).ok_or_else(|| AppError::from("Unknown protocol"))?;
    let current = vpn.status().await;
    if current.server_id == Some(server_id) && current.protocol.as_deref() == Some(parsed.as_str())
    {
        let _ = vpn.disconnect().await;
    }
    core.remove_protocol(server_id, parsed).await?;
    let protocols = core
        .list_server_protocols(server_id)
        .await?
        .into_iter()
        .map(ProtocolDto::from)
        .collect();
    Ok(protocols)
}

use crate::core::AppCore;
use crate::core::vpn::VpnManager;
use crate::error::AppError;
use crate::infra::db::{ServerRecord, UiStateRecord};
use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Serialize)]
pub struct ServerDto {
    pub id: i64,
    pub name: String,
    pub host: String,
    pub port: i64,
    pub username: String,
    pub host_fingerprint: Option<String>,
}

impl From<ServerRecord> for ServerDto {
    fn from(s: ServerRecord) -> Self {
        Self {
            id: s.id,
            name: s.name,
            host: s.host,
            port: s.port,
            username: s.username,
            host_fingerprint: s.host_fingerprint,
        }
    }
}

#[derive(Serialize)]
pub struct UiStateDto {
    pub active_server_id: Option<i64>,
    pub active_screen: String,
}

impl From<UiStateRecord> for UiStateDto {
    fn from(s: UiStateRecord) -> Self {
        Self {
            active_server_id: s.active_server_id,
            active_screen: s.active_screen,
        }
    }
}

#[derive(Serialize)]
pub struct BootstrapResponse {
    pub ui_state: UiStateDto,
    pub servers: Vec<ServerDto>,
}

#[derive(Deserialize)]
pub struct AddServerInput {
    pub name: String,
    pub host: String,
    pub port: Option<u16>,
    pub username: Option<String>,
    pub password: String,
}

#[tauri::command]
pub async fn bootstrap(core: State<'_, AppCore>) -> Result<BootstrapResponse, AppError> {
    let servers = core
        .list_servers()
        .await?
        .into_iter()
        .map(ServerDto::from)
        .collect();
    let ui_state = core
        .get_ui_state()
        .await?
        .map(UiStateDto::from)
        .unwrap_or(UiStateDto {
            active_server_id: None,
            active_screen: "dashboard".to_string(),
        });
    Ok(BootstrapResponse { ui_state, servers })
}

#[tauri::command]
pub async fn save_ui_state(
    core: State<'_, AppCore>,
    active_server_id: Option<i64>,
    active_screen: String,
) -> Result<(), AppError> {
    core.set_ui_state(active_server_id, &active_screen).await?;
    Ok(())
}

#[tauri::command]
pub async fn add_server(
    core: State<'_, AppCore>,
    input: AddServerInput,
) -> Result<ServerDto, AppError> {
    let port = input.port.unwrap_or(22);
    if port == 0 {
        return Err(AppError::from("SSH port must be between 1 and 65535"));
    }
    let username = input
        .username
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("root");

    let server = core
        .add_server_with_password(&input.name, &input.host, port, username, &input.password)
        .await?;
    let _ = core.set_ui_state(Some(server.id), "dashboard").await;
    Ok(ServerDto::from(server))
}

#[tauri::command]
pub async fn delete_server(
    core: State<'_, AppCore>,
    vpn: State<'_, VpnManager>,
    server_id: i64,
) -> Result<(), AppError> {
    if vpn.status().await.server_id == Some(server_id) {
        let _ = vpn.disconnect().await;
    }
    let deleted = core.delete_server(server_id).await?;
    if !deleted {
        return Err(AppError::from("Server not found"));
    }
    let _ = core.set_ui_state(None, "vpn").await;
    Ok(())
}

#[tauri::command]
pub async fn wipe_server(
    core: State<'_, AppCore>,
    vpn: State<'_, VpnManager>,
    server_id: i64,
) -> Result<(), AppError> {
    if vpn.status().await.server_id == Some(server_id) {
        let _ = vpn.disconnect().await;
    }
    core.wipe_and_delete_server(server_id).await?;
    let _ = core.set_ui_state(None, "vpn").await;
    Ok(())
}

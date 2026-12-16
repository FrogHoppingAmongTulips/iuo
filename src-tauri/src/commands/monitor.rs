use crate::core::AppCore;
use crate::error::AppError;
use serde::Serialize;
use tauri::State;

#[derive(Serialize)]
pub struct RestartResponse {
    pub status: String,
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

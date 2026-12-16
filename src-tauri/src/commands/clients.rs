use crate::core::{AppCore, ClientStatView};
use crate::error::AppError;
use crate::infra::db::VpnClientRecord;
use serde::Serialize;
use tauri::State;

#[derive(Serialize)]
pub struct ClientDto {
    pub id: i64,
    pub server_id: i64,
    pub name: String,
    pub created_at: i64,
}

impl From<VpnClientRecord> for ClientDto {
    fn from(c: VpnClientRecord) -> Self {
        Self {
            id: c.id,
            server_id: c.server_id,
            name: c.name,
            created_at: c.created_at,
        }
    }
}

#[derive(Serialize)]
pub struct ClientLinkDto {
    pub protocol: String,
    pub title: String,
    pub label: String,
    pub uri: String,
}

#[derive(Serialize)]
pub struct ClientLinksResponse {
    pub server_name: String,
    pub client_name: String,
    pub links: Vec<ClientLinkDto>,
}

#[tauri::command]
pub async fn list_server_clients(
    core: State<'_, AppCore>,
    server_id: i64,
) -> Result<Vec<ClientDto>, AppError> {
    let _ = core.get_server(server_id).await?;
    let clients = core
        .list_clients(server_id)
        .await?
        .into_iter()
        .map(ClientDto::from)
        .collect();
    Ok(clients)
}

#[tauri::command]
pub async fn create_server_client(
    core: State<'_, AppCore>,
    server_id: i64,
    name: String,
) -> Result<ClientDto, AppError> {
    let client = core.create_client(server_id, &name).await?;
    Ok(ClientDto::from(client))
}

#[tauri::command]
pub async fn delete_server_client(
    core: State<'_, AppCore>,
    server_id: i64,
    client_id: i64,
) -> Result<(), AppError> {
    let deleted = core.delete_client(server_id, client_id).await?;
    if !deleted {
        return Err(AppError::from("Client not found"));
    }
    Ok(())
}

#[tauri::command]
pub async fn get_client_links(
    core: State<'_, AppCore>,
    server_id: i64,
    client_id: i64,
) -> Result<ClientLinksResponse, AppError> {
    let (server, client, links) = core.build_links_for_client(server_id, client_id).await?;
    let dto_links = links
        .into_iter()
        .map(|l| ClientLinkDto {
            protocol: l.protocol.as_str().to_string(),
            title: l.protocol.title().to_string(),
            label: l.label,
            uri: l.uri,
        })
        .collect();
    Ok(ClientLinksResponse {
        server_name: server.name,
        client_name: client.name,
        links: dto_links,
    })
}

#[tauri::command]
pub async fn get_server_client_stats(
    core: State<'_, AppCore>,
    server_id: i64,
) -> Result<Vec<ClientStatView>, AppError> {
    let stats = core.fetch_server_client_stats(server_id).await?;
    Ok(stats)
}

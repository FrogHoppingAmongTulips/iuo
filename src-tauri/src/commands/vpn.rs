use crate::core::AppCore;
use crate::core::vpn::{NetworkProbe, RoutingMode, VpnManager, VpnStatus};
use crate::core::xray::ProtocolKind;
use crate::error::AppError;
use tauri::State;

#[tauri::command]
pub async fn get_vpn_status(vpn: State<'_, VpnManager>) -> Result<VpnStatus, AppError> {
    Ok(vpn.status().await)
}

#[tauri::command]
pub async fn connect_vpn(
    core: State<'_, AppCore>,
    vpn: State<'_, VpnManager>,
    server_id: i64,
    protocol: Option<String>,
    routing_mode: Option<String>,
    exit_server_id: Option<i64>,
) -> Result<VpnStatus, AppError> {
    let parsed_proto = match protocol.as_deref() {
        Some(raw) if !raw.trim().is_empty() => {
            Some(ProtocolKind::parse(raw).ok_or_else(|| AppError::from("Unknown protocol"))?)
        }
        _ => None,
    };
    let mode = routing_mode
        .as_deref()
        .map(RoutingMode::parse)
        .unwrap_or(RoutingMode::Global);

    let (server, active_proto, client, wg_client) =
        core.prepare_vpn_connection(server_id, parsed_proto).await?;

    let exit_prepared = match exit_server_id {
        Some(exit_id) if exit_id != server_id => Some(core.prepare_exit_hop(exit_id).await?),
        _ => None,
    };

    let split = core.get_split_tunnel_settings().await?;
    let exit_ref = exit_prepared
        .as_ref()
        .map(|(srv, proto, cli, wg)| (srv, proto, cli, wg.as_ref()));

    let status = vpn
        .connect(
            &server,
            &active_proto,
            &client,
            wg_client.as_ref(),
            exit_ref,
            mode,
            &split,
        )
        .await
        .map_err(|err| AppError::from(err.to_string()))?;
    Ok(status)
}

#[tauri::command]
pub async fn disconnect_vpn(vpn: State<'_, VpnManager>) -> Result<VpnStatus, AppError> {
    vpn.disconnect()
        .await
        .map_err(|err| AppError::from(err.to_string()))
}

#[tauri::command]
pub async fn probe_vpn_network(
    core: State<'_, AppCore>,
    vpn: State<'_, VpnManager>,
    server_id: Option<i64>,
) -> Result<NetworkProbe, AppError> {
    let (host, port) = if let Some(id) = server_id {
        if let Ok(server) = core.get_server(id).await {
            let protocols = core.list_server_protocols(id).await.unwrap_or_default();
            let active_port = protocols
                .iter()
                .find(|p| p.enabled && p.kind.transport_proto() == "tcp")
                .map(|p| p.port)
                .unwrap_or(server.port as u16);
            (Some(server.host), Some(active_port))
        } else {
            (None, None)
        }
    } else {
        (None, None)
    };
    Ok(vpn.probe_network(host.as_deref(), port).await)
}

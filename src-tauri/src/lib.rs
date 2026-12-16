mod commands;
mod core;
mod error;
mod infra;

use crate::core::AppCore;
use crate::infra::crypto::{Crypto, load_or_create_master_key};
use crate::infra::db::Database;
use std::env;
use std::path::PathBuf;
use tauri::Manager;
use tracing_subscriber::EnvFilter;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    tauri::Builder::default()
        .setup(|app| {
            let data_dir = resolve_data_dir(app)?;
            let master_key = load_or_create_master_key(&data_dir)?;
            let crypto = Crypto::new(&master_key);
            let db_path = data_dir.join("iuo.db");
            let db_url = format!("sqlite://{}?mode=rwc", db_path.display());
            let db = tauri::async_runtime::block_on(Database::connect(&db_url))?;
            let core = AppCore::new(db, crypto);
            app.manage(core);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::servers::bootstrap,
            commands::servers::save_ui_state,
            commands::servers::add_server,
            commands::servers::delete_server,
            commands::servers::wipe_server,
            commands::monitor::get_server_summary,
            commands::monitor::get_server_ports,
            commands::monitor::restart_server_xray,
            commands::protocols::list_server_protocols,
            commands::protocols::toggle_server_protocol,
            commands::protocols::install_server_protocol,
            commands::protocols::remove_server_protocol,
            commands::clients::list_server_clients,
            commands::clients::create_server_client,
            commands::clients::delete_server_client,
            commands::clients::get_client_links,
        ])
        .run(tauri::generate_context!())
        .expect("не удалось запустить приложение iuo");
}

fn resolve_data_dir(app: &tauri::App) -> Result<PathBuf, Box<dyn std::error::Error>> {
    if let Ok(custom) = env::var("IUO_DATA_DIR") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed));
        }
    }
    let dir = app.path().app_data_dir()?;
    Ok(dir)
}

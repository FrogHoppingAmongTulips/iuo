mod api;
mod bot;
mod config;
mod core;
mod crypto;
mod db;
mod ssh;

use crate::config::AppConfig;
use crate::core::AppCore;
use crate::crypto::Crypto;
use crate::db::Database;
use std::path::PathBuf;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let cfg = AppConfig::from_env()?;
    let crypto = Crypto::new(&cfg.master_key);
    let db = Database::connect(&cfg.database_url).await?;
    let core = AppCore::new(db, crypto);

    tracing::info!(
        api_bind = %cfg.api_bind,
        webapp_configured = cfg.webapp_url.is_some(),
        "tgvpn запущен"
    );

    let api_core = core.clone();
    let api_token = cfg.bot_token.clone();
    let api_bind = cfg.api_bind.clone();
    let web_dist = PathBuf::from("web/dist");

    let api_task = api::serve(
        &api_bind,
        api_core,
        api_token,
        cfg.admin_telegram_id,
        web_dist,
    );
    let bot_task = bot::run_bot(cfg.bot_token, core, cfg.admin_telegram_id, cfg.webapp_url);

    tokio::select! {
        res = api_task => {
            if let Err(err) = res {
                tracing::error!(error = %err, "ошибка HTTP-сервера Mini App");
                return Err(err.into());
            }
        }
        _ = bot_task => {}
    }

    Ok(())
}

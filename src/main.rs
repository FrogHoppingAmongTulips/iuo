#[allow(dead_code)]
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
        "бот запущен"
    );
    bot::run_bot(cfg.bot_token, core, cfg.admin_telegram_id).await;
    Ok(())
}

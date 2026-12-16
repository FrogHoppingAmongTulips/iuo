#[allow(dead_code)]
mod config;
#[allow(dead_code)]
mod core;
#[allow(dead_code)]
mod crypto;
#[allow(dead_code)]
mod db;
#[allow(dead_code)]
mod ssh;

use crate::config::AppConfig;
use crate::crypto::Crypto;
use crate::db::Database;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")))
        .init();

    let cfg = AppConfig::from_env()?;
    let _crypto = Crypto::new(&cfg.master_key);
    let _db = Database::connect(&cfg.database_url).await?;

    tracing::info!("конфигурация и база данных инициализированы");
    Ok(())
}

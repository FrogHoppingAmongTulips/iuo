#[path = "../agent/mod.rs"]
mod agent;
#[path = "../core/mod.rs"]
#[allow(dead_code)]
mod core;
#[path = "../crypto.rs"]
#[allow(dead_code)]
mod crypto;
#[path = "../db/mod.rs"]
#[allow(dead_code)]
mod db;
#[path = "../ssh/mod.rs"]
#[allow(dead_code)]
mod ssh;

use crate::agent::{AgentState, LocalExecutor, ensure_local_server_row, serve_agent};
use crate::core::xray::generate_random_hex;
use crate::crypto::Crypto;
use crate::db::Database;
use crate::ssh::RemoteExecutor;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let _ = dotenvy::dotenv();
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let data_dir = PathBuf::from(
        env::var("AGENT_DATA_DIR")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .unwrap_or_else(|| "/etc/tgvpn-agent".to_string()),
    );
    fs::create_dir_all(&data_dir)?;

    let master_key = load_or_create_master_key(&data_dir)?;
    let (token, token_created) = load_or_create_token(&data_dir)?;
    let bind_addr = env::var("AGENT_BIND")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| "0.0.0.0:9443".to_string());
    let server_name = env::var("AGENT_NAME")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| "VPS".to_string());
    let public_host = detect_public_host().await;

    let db_path = data_dir.join("agent.db");
    let database_url = format!("sqlite://{}?mode=rwc", db_path.display());
    let db = Database::connect(&database_url).await?;
    let server_id = ensure_local_server_row(&db, &server_name, &public_host).await?;
    let crypto = Crypto::new(&master_key);

    if token_created {
        tracing::info!(
            public_host = %public_host,
            bind = %bind_addr,
            token_file = %data_dir.join("agent.token").display(),
            "создан новый токен агента"
        );
    }

    let state = Arc::new(AgentState {
        db,
        crypto,
        token,
        server_id,
        server_name,
        public_host,
    });

    serve_agent(&bind_addr, state).await?;
    Ok(())
}

fn load_or_create_master_key(data_dir: &Path) -> Result<[u8; 32], Box<dyn std::error::Error>> {
    if let Ok(hex_str) = env::var("AGENT_MASTER_KEY") {
        let trimmed = hex_str.trim();
        if !trimmed.is_empty() {
            let bytes = hex::decode(trimmed)?;
            let arr: [u8; 32] = bytes
                .try_into()
                .map_err(|_| "AGENT_MASTER_KEY должен содержать 64 hex-символа")?;
            return Ok(arr);
        }
    }

    let path = data_dir.join("master.key");
    let hex_value = if path.exists() {
        fs::read_to_string(&path)?.trim().to_string()
    } else {
        let generated = generate_random_hex(32);
        write_secret_file(&path, &generated)?;
        generated
    };

    let bytes = hex::decode(hex_value)?;
    let arr: [u8; 32] = bytes
        .try_into()
        .map_err(|_| "некорректная длина файла master.key")?;
    Ok(arr)
}

fn load_or_create_token(data_dir: &Path) -> Result<(String, bool), Box<dyn std::error::Error>> {
    if let Ok(token) = env::var("AGENT_TOKEN") {
        let trimmed = token.trim();
        if !trimmed.is_empty() {
            return Ok((trimmed.to_string(), false));
        }
    }

    let path = data_dir.join("agent.token");
    if path.exists() {
        let existing = fs::read_to_string(&path)?.trim().to_string();
        if !existing.is_empty() {
            return Ok((existing, false));
        }
    }

    let generated = generate_random_hex(32);
    write_secret_file(&path, &generated)?;
    Ok((generated, true))
}

fn write_secret_file(path: &Path, content: &str) -> Result<(), std::io::Error> {
    fs::write(path, format!("{content}\n"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o600))?;
    }
    Ok(())
}

async fn detect_public_host() -> String {
    if let Ok(host) = env::var("AGENT_PUBLIC_HOST") {
        let trimmed = host.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    if let Ok(out) = LocalExecutor
        .exec("curl -4 -fsS --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}'")
        .await
    {
        let candidate = out.stdout.trim();
        if !candidate.is_empty() {
            return candidate.to_string();
        }
    }
    "127.0.0.1".to_string()
}

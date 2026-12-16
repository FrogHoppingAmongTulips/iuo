use std::env;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ConfigError {
    #[error("отсутствует переменная окружения {0}")]
    Missing(&'static str),
    #[error("некорректное значение переменной {0}: {1}")]
    Invalid(&'static str, String),
}

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub bot_token: String,
    pub admin_telegram_id: i64,
    pub master_key: [u8; 32],
    pub database_url: String,
    pub api_bind: String,
    pub webapp_url: Option<String>,
}

impl AppConfig {
    pub fn from_env() -> Result<Self, ConfigError> {
        let _ = dotenvy::dotenv();
        Self::from_lookup(|key| env::var(key).ok())
    }

    pub fn from_lookup<F>(lookup: F) -> Result<Self, ConfigError>
    where
        F: Fn(&str) -> Option<String>,
    {
        let bot_token = required_non_empty(&lookup, "BOT_TOKEN")?;
        let admin_raw = required_non_empty(&lookup, "ADMIN_TELEGRAM_ID")?;
        let admin_telegram_id = admin_raw.parse::<i64>().map_err(|_| {
            ConfigError::Invalid("ADMIN_TELEGRAM_ID", "ожидается целое число".into())
        })?;
        if admin_telegram_id <= 0 {
            return Err(ConfigError::Invalid(
                "ADMIN_TELEGRAM_ID",
                "идентификатор должен быть положительным".into(),
            ));
        }

        let master_hex = required_non_empty(&lookup, "MASTER_KEY")?;
        let decoded = hex::decode(master_hex).map_err(|_| {
            ConfigError::Invalid("MASTER_KEY", "ожидается корректная hex-строка".into())
        })?;
        let master_key: [u8; 32] = decoded.try_into().map_err(|_| {
            ConfigError::Invalid(
                "MASTER_KEY",
                "требуется ровно 32 байта (64 hex-символа)".into(),
            )
        })?;

        let database_url = lookup("DATABASE_URL")
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| "sqlite://tgvpn.db?mode=rwc".to_string());

        let api_bind = lookup("API_BIND")
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| "127.0.0.1:8080".to_string());

        let webapp_url = lookup("WEBAPP_URL")
            .map(|value| value.trim().trim_end_matches('/').to_string())
            .filter(|value| !value.is_empty());

        if let Some(ref url) = webapp_url
            && !url.starts_with("https://")
        {
            return Err(ConfigError::Invalid(
                "WEBAPP_URL",
                "адрес Mini App должен начинаться с https://".into(),
            ));
        }

        Ok(Self {
            bot_token,
            admin_telegram_id,
            master_key,
            database_url,
            api_bind,
            webapp_url,
        })
    }
}

fn required_non_empty<F>(lookup: &F, key: &'static str) -> Result<String, ConfigError>
where
    F: Fn(&str) -> Option<String>,
{
    let value = lookup(key).ok_or(ConfigError::Missing(key))?;
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(ConfigError::Invalid(
            key,
            "значение не может быть пустым".into(),
        ));
    }
    Ok(trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn sample_env() -> HashMap<&'static str, String> {
        HashMap::from([
            ("BOT_TOKEN", "12345:token".to_string()),
            ("ADMIN_TELEGRAM_ID", "998877".to_string()),
            ("MASTER_KEY", "ab".repeat(32)),
            ("DATABASE_URL", "sqlite::memory:".to_string()),
        ])
    }

    #[test]
    fn parses_valid_config() {
        let env = sample_env();
        let cfg = AppConfig::from_lookup(|k| env.get(k).cloned()).unwrap();
        assert_eq!(cfg.bot_token, "12345:token");
        assert_eq!(cfg.admin_telegram_id, 998877);
        assert_eq!(cfg.master_key, [0xab; 32]);
        assert_eq!(cfg.database_url, "sqlite::memory:");
        assert_eq!(cfg.api_bind, "127.0.0.1:8080");
        assert_eq!(cfg.webapp_url, None);
    }

    #[test]
    fn accepts_https_webapp_url_and_rejects_http() {
        let mut env = sample_env();
        env.insert(
            "WEBAPP_URL",
            "https://example.trycloudflare.com/".to_string(),
        );
        let cfg = AppConfig::from_lookup(|k| env.get(k).cloned()).unwrap();
        assert_eq!(
            cfg.webapp_url.as_deref(),
            Some("https://example.trycloudflare.com")
        );

        env.insert("WEBAPP_URL", "http://localhost:8080".to_string());
        let err = AppConfig::from_lookup(|k| env.get(k).cloned()).unwrap_err();
        assert!(matches!(err, ConfigError::Invalid("WEBAPP_URL", _)));
    }

    #[test]
    fn rejects_short_master_key() {
        let mut env = sample_env();
        env.insert("MASTER_KEY", "abcd".to_string());
        let err = AppConfig::from_lookup(|k| env.get(k).cloned()).unwrap_err();
        assert!(matches!(err, ConfigError::Invalid("MASTER_KEY", _)));
    }

    #[test]
    fn rejects_empty_bot_token() {
        let mut env = sample_env();
        env.insert("BOT_TOKEN", "   ".to_string());
        let err = AppConfig::from_lookup(|k| env.get(k).cloned()).unwrap_err();
        assert!(matches!(err, ConfigError::Invalid("BOT_TOKEN", _)));
    }

    #[test]
    fn rejects_non_positive_admin_id() {
        let mut env = sample_env();
        env.insert("ADMIN_TELEGRAM_ID", "0".to_string());
        let err = AppConfig::from_lookup(|k| env.get(k).cloned()).unwrap_err();
        assert!(matches!(err, ConfigError::Invalid("ADMIN_TELEGRAM_ID", _)));
    }
}

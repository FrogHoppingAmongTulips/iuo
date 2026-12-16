use hmac::{Hmac, Mac};
use serde::Deserialize;
use sha2::Sha256;
use std::time::{SystemTime, UNIX_EPOCH};
use thiserror::Error;
use url::form_urlencoded;

type HmacSha256 = Hmac<Sha256>;

const MAX_AUTH_AGE_SECS: i64 = 86_400;
const MAX_FUTURE_SKEW_SECS: i64 = 300;

#[derive(Debug, Error)]
pub enum AuthError {
    #[error("отсутствуют данные авторизации Telegram")]
    MissingInitData,
    #[error("некорректная подпись данных Telegram")]
    InvalidSignature,
    #[error("сессия Telegram устарела, откройте приложение заново")]
    Expired,
    #[error("не удалось прочитать данные пользователя Telegram")]
    InvalidUser,
    #[error("доступ запрещён")]
    Forbidden,
}

#[derive(Debug, Clone, Deserialize)]
pub struct TelegramUser {
    pub id: i64,
    pub first_name: Option<String>,
    pub username: Option<String>,
}

pub fn validate_init_data(
    init_data: &str,
    bot_token: &str,
    admin_telegram_id: i64,
) -> Result<TelegramUser, AuthError> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    validate_init_data_at(init_data, bot_token, admin_telegram_id, now)
}

pub fn validate_init_data_at(
    init_data: &str,
    bot_token: &str,
    admin_telegram_id: i64,
    now_unix: i64,
) -> Result<TelegramUser, AuthError> {
    let trimmed = init_data.trim();
    if trimmed.is_empty() {
        return Err(AuthError::MissingInitData);
    }

    let mut pairs: Vec<(String, String)> = Vec::new();
    let mut provided_hash: Option<String> = None;
    let mut auth_date: Option<i64> = None;
    let mut user_json: Option<String> = None;

    for (key, value) in form_urlencoded::parse(trimmed.as_bytes()) {
        let key_str = key.into_owned();
        let val_str = value.into_owned();
        if key_str == "hash" {
            provided_hash = Some(val_str);
            continue;
        }
        if key_str == "auth_date" {
            auth_date = val_str.parse::<i64>().ok();
        }
        if key_str == "user" {
            user_json = Some(val_str.clone());
        }
        pairs.push((key_str, val_str));
    }

    let hash_hex = provided_hash.ok_or(AuthError::InvalidSignature)?;
    let hash_bytes = hex::decode(hash_hex).map_err(|_| AuthError::InvalidSignature)?;

    pairs.sort_by(|a, b| a.0.cmp(&b.0));
    let data_check_string = pairs
        .iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("\n");

    let mut secret_mac =
        HmacSha256::new_from_slice(b"WebAppData").map_err(|_| AuthError::InvalidSignature)?;
    secret_mac.update(bot_token.as_bytes());
    let secret_key = secret_mac.finalize().into_bytes();

    let mut check_mac =
        HmacSha256::new_from_slice(&secret_key).map_err(|_| AuthError::InvalidSignature)?;
    check_mac.update(data_check_string.as_bytes());
    check_mac
        .verify_slice(&hash_bytes)
        .map_err(|_| AuthError::InvalidSignature)?;

    let ts = auth_date.ok_or(AuthError::Expired)?;
    if now_unix - ts > MAX_AUTH_AGE_SECS || ts - now_unix > MAX_FUTURE_SKEW_SECS {
        return Err(AuthError::Expired);
    }

    let raw_user = user_json.ok_or(AuthError::InvalidUser)?;
    let user: TelegramUser = serde_json::from_str(&raw_user).map_err(|_| AuthError::InvalidUser)?;
    if user.id != admin_telegram_id {
        return Err(AuthError::Forbidden);
    }

    Ok(user)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sign_init_data(bot_token: &str, auth_date: i64, user_id: i64) -> String {
        let user_json = format!(r#"{{"id":{user_id},"first_name":"Admin","username":"admin"}}"#);
        let mut pairs = vec![
            ("auth_date".to_string(), auth_date.to_string()),
            (
                "query_id".to_string(),
                "AAHdF6IQAAAAAN0XohDhrOrc".to_string(),
            ),
            ("user".to_string(), user_json),
        ];
        pairs.sort_by(|a, b| a.0.cmp(&b.0));
        let data_check_string = pairs
            .iter()
            .map(|(k, v)| format!("{k}={v}"))
            .collect::<Vec<_>>()
            .join("\n");

        let mut secret_mac = HmacSha256::new_from_slice(b"WebAppData").unwrap();
        secret_mac.update(bot_token.as_bytes());
        let secret_key = secret_mac.finalize().into_bytes();

        let mut check_mac = HmacSha256::new_from_slice(&secret_key).unwrap();
        check_mac.update(data_check_string.as_bytes());
        let hash_hex = hex::encode(check_mac.finalize().into_bytes());

        let mut serializer = form_urlencoded::Serializer::new(String::new());
        for (k, v) in pairs {
            serializer.append_pair(&k, &v);
        }
        serializer.append_pair("hash", &hash_hex);
        serializer.finish()
    }

    #[test]
    fn validates_signed_admin_init_data() {
        let token = "123456:ABC-DEF";
        let now = 1_765_000_000;
        let init_data = sign_init_data(token, now - 10, 777);
        let user = validate_init_data_at(&init_data, token, 777, now).unwrap();
        assert_eq!(user.id, 777);
        assert_eq!(user.username.as_deref(), Some("admin"));
    }

    #[test]
    fn rejects_non_admin_user() {
        let token = "123456:ABC-DEF";
        let now = 1_765_000_000;
        let init_data = sign_init_data(token, now - 10, 999);
        let err = validate_init_data_at(&init_data, token, 777, now).unwrap_err();
        assert!(matches!(err, AuthError::Forbidden));
    }

    #[test]
    fn rejects_tampered_or_expired_init_data() {
        let token = "123456:ABC-DEF";
        let now = 1_765_000_000;
        let tampered = sign_init_data("wrong-token", now - 10, 777);
        assert!(matches!(
            validate_init_data_at(&tampered, token, 777, now),
            Err(AuthError::InvalidSignature)
        ));

        let expired = sign_init_data(token, now - 100_000, 777);
        assert!(matches!(
            validate_init_data_at(&expired, token, 777, now),
            Err(AuthError::Expired)
        ));
    }
}

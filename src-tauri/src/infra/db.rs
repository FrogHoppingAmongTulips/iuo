use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::{FromRow, SqlitePool};
use std::str::FromStr;
use std::time::{SystemTime, UNIX_EPOCH};
use thiserror::Error;

pub const DEFAULT_PROFILE_KEY: &str = "default";

#[derive(Debug, Error)]
pub enum DbError {
    #[error("Database error: {0}")]
    Sqlx(#[from] sqlx::Error),
    #[error("Database migration error: {0}")]
    Migrate(#[from] sqlx::migrate::MigrateError),
}

#[derive(Debug, Clone, FromRow)]
pub struct ServerRecord {
    pub id: i64,
    pub name: String,
    pub host: String,
    pub port: i64,
    pub username: String,
    pub encrypted_private_key: String,
    pub public_key: String,
    pub host_fingerprint: Option<String>,
}

#[derive(Debug, Clone, FromRow)]
pub struct ServerProtocolRecord {
    pub protocol: String,
    pub enabled: i64,
    pub port: i64,
    pub encrypted_settings: String,
}

#[derive(Debug, Clone, FromRow)]
pub struct VpnClientRecord {
    pub id: i64,
    pub server_id: i64,
    pub name: String,
    pub uuid: String,
    pub hy2_password: String,
    pub enabled: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, FromRow)]
pub struct ClientStatsRecord {
    pub uplink_bytes: i64,
    pub downlink_bytes: i64,
    pub last_xray_up: i64,
    pub last_xray_down: i64,
    pub last_seen_at: Option<i64>,
}

#[derive(Debug, Clone, FromRow)]
pub struct ClientWgKeyRecord {
    pub client_id: i64,
    pub encrypted_private_key: String,
    pub public_key: String,
    pub ip_address: String,
}

#[derive(Debug, Clone, FromRow)]
pub struct SplitTunnelConfigRecord {
    pub enabled: i64,
    pub mode: String,
    pub use_tun: i64,
}

#[derive(Debug, Clone, FromRow)]
pub struct SplitTunnelRuleRecord {
    pub id: i64,
    pub kind: String,
    pub value: String,
    pub display_name: String,
}

#[derive(Debug, Clone, FromRow)]
pub struct UiStateRecord {
    pub active_server_id: Option<i64>,
    pub active_screen: String,
}

#[derive(Debug, Clone, FromRow)]
pub struct AppSettingsRecord {
    pub language: String,
    pub mask_ips: i64,
}

#[derive(Debug, Clone)]
pub struct NewServer {
    pub name: String,
    pub host: String,
    pub port: i64,
    pub username: String,
    pub encrypted_private_key: String,
    pub public_key: String,
    pub host_fingerprint: Option<String>,
}

#[derive(Debug, Clone)]
pub struct UpsertProtocol {
    pub server_id: i64,
    pub protocol: String,
    pub enabled: bool,
    pub port: i64,
    pub encrypted_settings: String,
}

#[derive(Clone)]
pub struct Database {
    pool: SqlitePool,
}

impl Database {
    pub async fn connect(database_url: &str) -> Result<Self, DbError> {
        let options = SqliteConnectOptions::from_str(database_url)?
            .create_if_missing(true)
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(5)
            .connect_with(options)
            .await?;
        sqlx::migrate!("./migrations").run(&pool).await?;
        Ok(Self { pool })
    }

    pub async fn create_server(&self, server: NewServer) -> Result<ServerRecord, DbError> {
        let now = unix_now();
        let id = sqlx::query_scalar::<_, i64>(
            "INSERT INTO servers (name, host, port, username, encrypted_private_key, public_key, host_fingerprint, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
             RETURNING id",
        )
        .bind(server.name)
        .bind(server.host)
        .bind(server.port)
        .bind(server.username)
        .bind(server.encrypted_private_key)
        .bind(server.public_key)
        .bind(server.host_fingerprint)
        .bind(now)
        .fetch_one(&self.pool)
        .await?;
        self.get_server(id)
            .await?
            .ok_or_else(|| DbError::Sqlx(sqlx::Error::RowNotFound))
    }

    pub async fn list_servers(&self) -> Result<Vec<ServerRecord>, DbError> {
        let rows = sqlx::query_as::<_, ServerRecord>(
            "SELECT id, name, host, port, username, encrypted_private_key, public_key, host_fingerprint
             FROM servers
             ORDER BY id ASC",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    pub async fn get_server(&self, id: i64) -> Result<Option<ServerRecord>, DbError> {
        let row = sqlx::query_as::<_, ServerRecord>(
            "SELECT id, name, host, port, username, encrypted_private_key, public_key, host_fingerprint
             FROM servers
             WHERE id = ?1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row)
    }

    pub async fn update_server_fingerprint(
        &self,
        id: i64,
        fingerprint: &str,
    ) -> Result<(), DbError> {
        let now = unix_now();
        sqlx::query("UPDATE servers SET host_fingerprint = ?1, updated_at = ?2 WHERE id = ?3")
            .bind(fingerprint)
            .bind(now)
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn delete_server(&self, id: i64) -> Result<bool, DbError> {
        let res = sqlx::query("DELETE FROM servers WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn upsert_protocol(
        &self,
        input: UpsertProtocol,
    ) -> Result<ServerProtocolRecord, DbError> {
        let now = unix_now();
        let enabled_int = i64::from(input.enabled);
        sqlx::query(
            "INSERT INTO server_protocols (server_id, protocol, enabled, port, encrypted_settings, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
             ON CONFLICT(server_id, protocol) DO UPDATE SET
                 enabled = excluded.enabled,
                 port = excluded.port,
                 encrypted_settings = excluded.encrypted_settings,
                 updated_at = excluded.updated_at",
        )
        .bind(input.server_id)
        .bind(&input.protocol)
        .bind(enabled_int)
        .bind(input.port)
        .bind(&input.encrypted_settings)
        .bind(now)
        .execute(&self.pool)
        .await?;
        self.get_protocol(input.server_id, &input.protocol)
            .await?
            .ok_or_else(|| DbError::Sqlx(sqlx::Error::RowNotFound))
    }

    pub async fn get_protocol(
        &self,
        server_id: i64,
        protocol: &str,
    ) -> Result<Option<ServerProtocolRecord>, DbError> {
        let row = sqlx::query_as::<_, ServerProtocolRecord>(
            "SELECT protocol, enabled, port, encrypted_settings
             FROM server_protocols
             WHERE server_id = ?1 AND protocol = ?2",
        )
        .bind(server_id)
        .bind(protocol)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row)
    }

    pub async fn list_protocols(
        &self,
        server_id: i64,
    ) -> Result<Vec<ServerProtocolRecord>, DbError> {
        let rows = sqlx::query_as::<_, ServerProtocolRecord>(
            "SELECT protocol, enabled, port, encrypted_settings
             FROM server_protocols
             WHERE server_id = ?1
             ORDER BY id ASC",
        )
        .bind(server_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    pub async fn delete_protocol(&self, server_id: i64, protocol: &str) -> Result<bool, DbError> {
        let res =
            sqlx::query("DELETE FROM server_protocols WHERE server_id = ?1 AND protocol = ?2")
                .bind(server_id)
                .bind(protocol)
                .execute(&self.pool)
                .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn create_client(
        &self,
        server_id: i64,
        name: &str,
        uuid: &str,
        hy2_password: &str,
    ) -> Result<VpnClientRecord, DbError> {
        let now = unix_now();
        let id = sqlx::query_scalar::<_, i64>(
            "INSERT INTO vpn_clients (server_id, name, uuid, hy2_password, enabled, created_at)
             VALUES (?1, ?2, ?3, ?4, 1, ?5)
             RETURNING id",
        )
        .bind(server_id)
        .bind(name)
        .bind(uuid)
        .bind(hy2_password)
        .bind(now)
        .fetch_one(&self.pool)
        .await?;
        self.get_client(id)
            .await?
            .ok_or_else(|| DbError::Sqlx(sqlx::Error::RowNotFound))
    }

    pub async fn get_client(&self, id: i64) -> Result<Option<VpnClientRecord>, DbError> {
        let row = sqlx::query_as::<_, VpnClientRecord>(
            "SELECT id, server_id, name, uuid, hy2_password, enabled, created_at
             FROM vpn_clients
             WHERE id = ?1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row)
    }

    pub async fn list_clients(&self, server_id: i64) -> Result<Vec<VpnClientRecord>, DbError> {
        let rows = sqlx::query_as::<_, VpnClientRecord>(
            "SELECT id, server_id, name, uuid, hy2_password, enabled, created_at
             FROM vpn_clients
             WHERE server_id = ?1
             ORDER BY id ASC",
        )
        .bind(server_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    pub async fn delete_client(&self, id: i64) -> Result<bool, DbError> {
        let res = sqlx::query("DELETE FROM vpn_clients WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn get_client_stats(
        &self,
        client_id: i64,
    ) -> Result<Option<ClientStatsRecord>, DbError> {
        let row = sqlx::query_as::<_, ClientStatsRecord>(
            "SELECT uplink_bytes, downlink_bytes, last_xray_up, last_xray_down, last_seen_at
             FROM client_stats
             WHERE client_id = ?1",
        )
        .bind(client_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row)
    }

    pub async fn record_client_traffic_snapshot(
        &self,
        client_id: i64,
        current_up: i64,
        current_down: i64,
        is_online: bool,
    ) -> Result<ClientStatsRecord, DbError> {
        let now = unix_now();
        let existing = self.get_client_stats(client_id).await?;
        let (prev_up, prev_down, prev_last_up, prev_last_down, prev_seen) = match existing {
            Some(rec) => (
                rec.uplink_bytes,
                rec.downlink_bytes,
                rec.last_xray_up,
                rec.last_xray_down,
                rec.last_seen_at,
            ),
            None => (0, 0, 0, 0, None),
        };

        let delta_up = if current_up >= prev_last_up {
            current_up - prev_last_up
        } else {
            current_up
        };
        let delta_down = if current_down >= prev_last_down {
            current_down - prev_last_down
        } else {
            current_down
        };

        let total_up = prev_up.saturating_add(delta_up.max(0));
        let total_down = prev_down.saturating_add(delta_down.max(0));
        let last_seen = if is_online || delta_up > 0 || delta_down > 0 {
            Some(now)
        } else {
            prev_seen
        };

        sqlx::query(
            "INSERT INTO client_stats (client_id, uplink_bytes, downlink_bytes, last_xray_up, last_xray_down, last_seen_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(client_id) DO UPDATE SET
                 uplink_bytes = excluded.uplink_bytes,
                 downlink_bytes = excluded.downlink_bytes,
                 last_xray_up = excluded.last_xray_up,
                 last_xray_down = excluded.last_xray_down,
                 last_seen_at = excluded.last_seen_at,
                 updated_at = excluded.updated_at",
        )
        .bind(client_id)
        .bind(total_up)
        .bind(total_down)
        .bind(current_up.max(0))
        .bind(current_down.max(0))
        .bind(last_seen)
        .bind(now)
        .execute(&self.pool)
        .await?;

        self.get_client_stats(client_id)
            .await?
            .ok_or_else(|| DbError::Sqlx(sqlx::Error::RowNotFound))
    }

    pub async fn upsert_client_wg_key(
        &self,
        client_id: i64,
        encrypted_private_key: &str,
        public_key: &str,
        ip_address: &str,
    ) -> Result<ClientWgKeyRecord, DbError> {
        sqlx::query(
            "INSERT INTO client_wg_keys (client_id, encrypted_private_key, public_key, ip_address)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(client_id) DO UPDATE SET
                 encrypted_private_key = excluded.encrypted_private_key,
                 public_key = excluded.public_key,
                 ip_address = excluded.ip_address",
        )
        .bind(client_id)
        .bind(encrypted_private_key)
        .bind(public_key)
        .bind(ip_address)
        .execute(&self.pool)
        .await?;
        self.get_client_wg_key(client_id)
            .await?
            .ok_or_else(|| DbError::Sqlx(sqlx::Error::RowNotFound))
    }

    pub async fn get_client_wg_key(
        &self,
        client_id: i64,
    ) -> Result<Option<ClientWgKeyRecord>, DbError> {
        let row = sqlx::query_as::<_, ClientWgKeyRecord>(
            "SELECT client_id, encrypted_private_key, public_key, ip_address
             FROM client_wg_keys
             WHERE client_id = ?1",
        )
        .bind(client_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row)
    }

    pub async fn list_client_wg_keys_for_server(
        &self,
        server_id: i64,
    ) -> Result<Vec<ClientWgKeyRecord>, DbError> {
        let rows = sqlx::query_as::<_, ClientWgKeyRecord>(
            "SELECT k.client_id, k.encrypted_private_key, k.public_key, k.ip_address
             FROM client_wg_keys k
             INNER JOIN vpn_clients c ON c.id = k.client_id
             WHERE c.server_id = ?1
             ORDER BY k.client_id ASC",
        )
        .bind(server_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    pub async fn get_split_tunnel_config(&self) -> Result<SplitTunnelConfigRecord, DbError> {
        let row = sqlx::query_as::<_, SplitTunnelConfigRecord>(
            "SELECT enabled, mode, use_tun
             FROM split_tunnel_config
             WHERE profile_key = ?1",
        )
        .bind(DEFAULT_PROFILE_KEY)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.unwrap_or(SplitTunnelConfigRecord {
            enabled: 0,
            mode: "bypass".to_string(),
            use_tun: 0,
        }))
    }

    pub async fn set_split_tunnel_config(
        &self,
        enabled: bool,
        mode: &str,
        use_tun: bool,
    ) -> Result<SplitTunnelConfigRecord, DbError> {
        let now = unix_now();
        let norm_mode = if mode == "only" { "only" } else { "bypass" };
        sqlx::query(
            "INSERT INTO split_tunnel_config (profile_key, enabled, mode, use_tun, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(profile_key) DO UPDATE SET
                 enabled = excluded.enabled,
                 mode = excluded.mode,
                 use_tun = excluded.use_tun,
                 updated_at = excluded.updated_at",
        )
        .bind(DEFAULT_PROFILE_KEY)
        .bind(i64::from(enabled))
        .bind(norm_mode)
        .bind(i64::from(use_tun))
        .bind(now)
        .execute(&self.pool)
        .await?;
        self.get_split_tunnel_config().await
    }

    pub async fn list_split_tunnel_rules(&self) -> Result<Vec<SplitTunnelRuleRecord>, DbError> {
        let rows = sqlx::query_as::<_, SplitTunnelRuleRecord>(
            "SELECT id, kind, value, display_name
             FROM split_tunnel_rules
             ORDER BY id ASC",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    pub async fn add_split_tunnel_rule(
        &self,
        kind: &str,
        value: &str,
        display_name: &str,
    ) -> Result<SplitTunnelRuleRecord, DbError> {
        let now = unix_now();
        sqlx::query(
            "INSERT INTO split_tunnel_rules (kind, value, display_name, created_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(kind, value) DO UPDATE SET display_name = excluded.display_name",
        )
        .bind(kind)
        .bind(value)
        .bind(display_name)
        .bind(now)
        .execute(&self.pool)
        .await?;

        let row = sqlx::query_as::<_, SplitTunnelRuleRecord>(
            "SELECT id, kind, value, display_name
             FROM split_tunnel_rules
             WHERE kind = ?1 AND value = ?2",
        )
        .bind(kind)
        .bind(value)
        .fetch_one(&self.pool)
        .await?;
        Ok(row)
    }

    pub async fn delete_split_tunnel_rule(&self, id: i64) -> Result<bool, DbError> {
        let res = sqlx::query("DELETE FROM split_tunnel_rules WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn set_ui_state(
        &self,
        active_server_id: Option<i64>,
        active_screen: &str,
    ) -> Result<(), DbError> {
        let now = unix_now();
        sqlx::query(
            "INSERT INTO ui_state (profile_key, active_server_id, active_screen, updated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(profile_key) DO UPDATE SET
                 active_server_id = excluded.active_server_id,
                 active_screen = excluded.active_screen,
                 updated_at = excluded.updated_at",
        )
        .bind(DEFAULT_PROFILE_KEY)
        .bind(active_server_id)
        .bind(active_screen)
        .bind(now)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn get_ui_state(&self) -> Result<Option<UiStateRecord>, DbError> {
        let row = sqlx::query_as::<_, UiStateRecord>(
            "SELECT active_server_id, active_screen
             FROM ui_state
             WHERE profile_key = ?1",
        )
        .bind(DEFAULT_PROFILE_KEY)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row)
    }

    pub async fn get_app_settings(&self) -> Result<AppSettingsRecord, DbError> {
        let row = sqlx::query_as::<_, AppSettingsRecord>(
            "SELECT language, mask_ips
             FROM app_settings
             WHERE profile_key = ?1",
        )
        .bind(DEFAULT_PROFILE_KEY)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.unwrap_or(AppSettingsRecord {
            language: "en".to_string(),
            mask_ips: 1,
        }))
    }

    pub async fn set_app_settings(
        &self,
        language: &str,
        mask_ips: bool,
    ) -> Result<AppSettingsRecord, DbError> {
        let now = unix_now();
        let norm_lang = if language.eq_ignore_ascii_case("ru") {
            "ru"
        } else {
            "en"
        };
        sqlx::query(
            "INSERT INTO app_settings (profile_key, language, mask_ips, updated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(profile_key) DO UPDATE SET
                 language = excluded.language,
                 mask_ips = excluded.mask_ips,
                 updated_at = excluded.updated_at",
        )
        .bind(DEFAULT_PROFILE_KEY)
        .bind(norm_lang)
        .bind(i64::from(mask_ips))
        .bind(now)
        .execute(&self.pool)
        .await?;
        self.get_app_settings().await
    }
}

fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn test_db() -> Database {
        Database::connect("sqlite::memory:").await.unwrap()
    }

    #[tokio::test]
    async fn manages_servers_protocols_clients_and_ui_state() {
        let db = test_db().await;
        let server = db
            .create_server(NewServer {
                name: "DE-1".into(),
                host: "198.51.100.10".into(),
                port: 22,
                username: "root".into(),
                encrypted_private_key: "enc-key".into(),
                public_key: "ssh-ed25519 AAAA test".into(),
                host_fingerprint: None,
            })
            .await
            .unwrap();

        db.update_server_fingerprint(server.id, "SHA256:abc")
            .await
            .unwrap();
        let fetched = db.get_server(server.id).await.unwrap().unwrap();
        assert_eq!(fetched.host_fingerprint.as_deref(), Some("SHA256:abc"));
        assert_eq!(db.list_servers().await.unwrap().len(), 1);

        let proto = db
            .upsert_protocol(UpsertProtocol {
                server_id: server.id,
                protocol: "vless_vision".into(),
                enabled: true,
                port: 443,
                encrypted_settings: "enc-json".into(),
            })
            .await
            .unwrap();
        assert_eq!(proto.port, 443);
        assert_eq!(proto.enabled, 1);

        let client = db
            .create_client(server.id, "Max", "uuid-1", "pass-1")
            .await
            .unwrap();
        assert_eq!(client.name, "Max");
        assert_eq!(db.list_clients(server.id).await.unwrap().len(), 1);

        db.set_ui_state(Some(server.id), "servers").await.unwrap();
        let state = db.get_ui_state().await.unwrap().unwrap();
        assert_eq!(state.active_server_id, Some(server.id));
        assert_eq!(state.active_screen, "servers");

        assert!(db.delete_server(server.id).await.unwrap());
        assert!(db.list_protocols(server.id).await.unwrap().is_empty());
        assert!(db.list_clients(server.id).await.unwrap().is_empty());
        let state_after = db.get_ui_state().await.unwrap().unwrap();
        assert_eq!(state_after.active_server_id, None);
    }

    #[tokio::test]
    async fn deletes_single_client() {
        let db = test_db().await;
        let server = db
            .create_server(NewServer {
                name: "NL-1".into(),
                host: "198.51.100.20".into(),
                port: 22,
                username: "root".into(),
                encrypted_private_key: "enc-key".into(),
                public_key: "ssh-ed25519 AAAA test".into(),
                host_fingerprint: None,
            })
            .await
            .unwrap();
        let client = db
            .create_client(server.id, "iPhone", "uuid-2", "pass-2")
            .await
            .unwrap();
        assert!(db.delete_client(client.id).await.unwrap());
        assert!(!db.delete_client(client.id).await.unwrap());
    }

    #[tokio::test]
    async fn deletes_single_protocol() {
        let db = test_db().await;
        let server = db
            .create_server(NewServer {
                name: "FI-1".into(),
                host: "198.51.100.30".into(),
                port: 22,
                username: "root".into(),
                encrypted_private_key: "enc-key".into(),
                public_key: "ssh-ed25519 AAAA test".into(),
                host_fingerprint: None,
            })
            .await
            .unwrap();
        db.upsert_protocol(UpsertProtocol {
            server_id: server.id,
            protocol: "hysteria2".into(),
            enabled: true,
            port: 8443,
            encrypted_settings: "enc".into(),
        })
        .await
        .unwrap();
        assert!(db.delete_protocol(server.id, "hysteria2").await.unwrap());
        assert!(
            db.get_protocol(server.id, "hysteria2")
                .await
                .unwrap()
                .is_none()
        );
    }

    #[tokio::test]
    async fn accumulates_client_stats_across_xray_restart_and_stores_rules() {
        let db = test_db().await;
        let server = db
            .create_server(NewServer {
                name: "DE-2".into(),
                host: "198.51.100.40".into(),
                port: 22,
                username: "root".into(),
                encrypted_private_key: "enc".into(),
                public_key: "ssh-ed25519 AAAA test".into(),
                host_fingerprint: None,
            })
            .await
            .unwrap();
        let client = db
            .create_client(server.id, "MacBook", "uuid-3", "pass-3")
            .await
            .unwrap();

        let s1 = db
            .record_client_traffic_snapshot(client.id, 1000, 5000, true)
            .await
            .unwrap();
        assert_eq!(s1.uplink_bytes, 1000);
        assert_eq!(s1.downlink_bytes, 5000);
        assert!(s1.last_seen_at.is_some());

        let s2 = db
            .record_client_traffic_snapshot(client.id, 400, 1200, false)
            .await
            .unwrap();
        assert_eq!(s2.uplink_bytes, 1400);
        assert_eq!(s2.downlink_bytes, 6200);

        let cfg = db
            .set_split_tunnel_config(true, "only", true)
            .await
            .unwrap();
        assert_eq!(cfg.enabled, 1);
        assert_eq!(cfg.mode, "only");
        assert_eq!(cfg.use_tun, 1);

        let rule = db
            .add_split_tunnel_rule("domain", ".ru", ".ru")
            .await
            .unwrap();
        assert_eq!(db.list_split_tunnel_rules().await.unwrap().len(), 1);
        assert!(db.delete_split_tunnel_rule(rule.id).await.unwrap());

        let defaults = db.get_app_settings().await.unwrap();
        assert_eq!(defaults.language, "en");
        assert_eq!(defaults.mask_ips, 1);

        let updated = db.set_app_settings("ru", false).await.unwrap();
        assert_eq!(updated.language, "ru");
        assert_eq!(updated.mask_ips, 0);
    }
}

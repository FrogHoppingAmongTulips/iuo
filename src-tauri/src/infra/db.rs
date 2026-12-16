use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::{FromRow, SqlitePool};
use std::str::FromStr;
use std::time::{SystemTime, UNIX_EPOCH};
use thiserror::Error;

pub const DEFAULT_PROFILE_KEY: &str = "default";

#[derive(Debug, Error)]
pub enum DbError {
    #[error("ошибка базы данных: {0}")]
    Sqlx(#[from] sqlx::Error),
    #[error("ошибка миграции базы данных: {0}")]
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
}

#[derive(Debug, Clone, FromRow)]
pub struct UiStateRecord {
    pub active_server_id: Option<i64>,
    pub active_screen: String,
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
            "SELECT id, server_id, name, uuid, hy2_password, enabled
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
            "SELECT id, server_id, name, uuid, hy2_password, enabled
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
            .create_client(server.id, "Максим", "uuid-1", "pass-1")
            .await
            .unwrap();
        assert_eq!(client.name, "Максим");
        assert_eq!(db.list_clients(server.id).await.unwrap().len(), 1);

        db.set_ui_state(Some(server.id), "protocols").await.unwrap();
        let state = db.get_ui_state().await.unwrap().unwrap();
        assert_eq!(state.active_server_id, Some(server.id));
        assert_eq!(state.active_screen, "protocols");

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
}

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use russh::client::{self, Handle};
use russh::keys::{HashAlg, PrivateKeyWithHashAlg, decode_secret_key};
use russh::{ChannelMsg, Disconnect};
use std::future::Future;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use thiserror::Error;
use tokio::time::timeout;

pub const DEFAULT_CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
pub const DEFAULT_COMMAND_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Error)]
pub enum SshError {
    #[error("превышено время ожидания SSH-операции")]
    Timeout,
    #[error("ошибка подключения по SSH: {0}")]
    Connection(String),
    #[error("ошибка авторизации на сервере")]
    AuthFailed,
    #[error("отпечаток ключа сервера не совпадает с сохранённым")]
    FingerprintMismatch,
    #[error("некорректный приватный SSH-ключ: {0}")]
    InvalidKey(String),
    #[error("ошибка выполнения команды на сервере: {0}")]
    Command(String),
}

#[derive(Debug, Clone)]
pub struct SshTarget {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub expected_fingerprint: Option<String>,
}

#[derive(Debug, Clone)]
pub struct CommandOutput {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: u32,
}

impl CommandOutput {
    pub fn success(&self) -> bool {
        self.exit_code == 0
    }
}

pub trait RemoteExecutor: Send + Sync {
    fn exec_with_timeout(
        &self,
        command: &str,
        command_timeout: Duration,
    ) -> impl Future<Output = Result<CommandOutput, SshError>> + Send;

    fn exec(&self, command: &str) -> impl Future<Output = Result<CommandOutput, SshError>> + Send {
        self.exec_with_timeout(command, DEFAULT_COMMAND_TIMEOUT)
    }

    fn write_file_atomic(
        &self,
        remote_path: &str,
        content: &[u8],
        mode: &str,
    ) -> impl Future<Output = Result<(), SshError>> + Send {
        async move {
            let script = build_atomic_write_script(remote_path, content, mode);
            let output = self
                .exec_with_timeout(&script, DEFAULT_COMMAND_TIMEOUT)
                .await?;
            if !output.success() {
                return Err(SshError::Command(format!(
                    "не удалось записать файл {}: {}",
                    remote_path,
                    output.stderr.trim()
                )));
            }
            Ok(())
        }
    }
}

struct ClientHandler {
    expected_fingerprint: Option<String>,
    observed_fingerprint: Arc<Mutex<Option<String>>>,
    fingerprint_mismatch: Arc<Mutex<bool>>,
}

impl client::Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        server_public_key: &russh::keys::PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let fingerprint = server_public_key
            .public_key()
            .fingerprint(HashAlg::Sha256)
            .to_string();
        if let Ok(mut guard) = self.observed_fingerprint.lock() {
            *guard = Some(fingerprint.clone());
        }
        if let Some(expected) = &self.expected_fingerprint
            && expected != &fingerprint
        {
            if let Ok(mut mismatch) = self.fingerprint_mismatch.lock() {
                *mismatch = true;
            }
            return Ok(false);
        }
        Ok(true)
    }
}

pub struct SshSession {
    handle: Handle<ClientHandler>,
    host_fingerprint: String,
}

impl SshSession {
    pub async fn connect_with_password(
        target: &SshTarget,
        password: &str,
        connect_timeout: Duration,
    ) -> Result<Self, SshError> {
        let (mut handle, host_fingerprint) = open_connection(target, connect_timeout).await?;
        let auth = timeout(
            connect_timeout,
            handle.authenticate_password(target.username.clone(), password.to_string()),
        )
        .await
        .map_err(|_| SshError::Timeout)?
        .map_err(|err| SshError::Connection(err.to_string()))?;

        if !auth.success() {
            return Err(SshError::AuthFailed);
        }

        Ok(Self {
            handle,
            host_fingerprint,
        })
    }

    pub async fn connect_with_private_key(
        target: &SshTarget,
        private_key_openssh: &str,
        connect_timeout: Duration,
    ) -> Result<Self, SshError> {
        let secret_key = decode_secret_key(private_key_openssh, None)
            .map_err(|err| SshError::InvalidKey(err.to_string()))?;
        let (mut handle, host_fingerprint) = open_connection(target, connect_timeout).await?;
        let rsa_hash = timeout(connect_timeout, handle.best_supported_rsa_hash())
            .await
            .map_err(|_| SshError::Timeout)?
            .map_err(|err| SshError::Connection(err.to_string()))?
            .flatten();
        let key_with_alg = PrivateKeyWithHashAlg::new(Arc::new(secret_key), rsa_hash);
        let auth = timeout(
            connect_timeout,
            handle.authenticate_publickey(target.username.clone(), key_with_alg),
        )
        .await
        .map_err(|_| SshError::Timeout)?
        .map_err(|err| SshError::Connection(err.to_string()))?;

        if !auth.success() {
            return Err(SshError::AuthFailed);
        }

        Ok(Self {
            handle,
            host_fingerprint,
        })
    }

    pub fn host_fingerprint(&self) -> &str {
        &self.host_fingerprint
    }

    pub async fn install_public_key(&self, public_key_openssh: &str) -> Result<(), SshError> {
        let script = build_install_key_script(public_key_openssh);
        let output = self.exec(&script).await?;
        if !output.success() {
            return Err(SshError::Command(format!(
                "не удалось установить SSH-ключ: {}",
                output.stderr.trim()
            )));
        }
        Ok(())
    }

    pub async fn remove_public_key(&self, public_key_openssh: &str) -> Result<(), SshError> {
        let trimmed = public_key_openssh.trim();
        if trimmed.is_empty() {
            return Ok(());
        }
        let script = build_remove_key_script(trimmed);
        let output = self.exec(&script).await?;
        if !output.success() {
            return Err(SshError::Command(format!(
                "не удалось удалить SSH-ключ: {}",
                output.stderr.trim()
            )));
        }
        Ok(())
    }

    pub async fn close(&self) -> Result<(), SshError> {
        self.handle
            .disconnect(Disconnect::ByApplication, "", "en")
            .await
            .map_err(|err| SshError::Connection(err.to_string()))
    }
}

impl RemoteExecutor for SshSession {
    async fn exec_with_timeout(
        &self,
        command: &str,
        command_timeout: Duration,
    ) -> Result<CommandOutput, SshError> {
        timeout(command_timeout, async {
            let mut channel = self
                .handle
                .channel_open_session()
                .await
                .map_err(|err| SshError::Command(err.to_string()))?;
            channel
                .exec(true, command)
                .await
                .map_err(|err| SshError::Command(err.to_string()))?;

            let mut stdout = Vec::new();
            let mut stderr = Vec::new();
            let mut exit_code = 0u32;

            while let Some(msg) = channel.wait().await {
                match msg {
                    ChannelMsg::Data { data } => stdout.extend_from_slice(&data),
                    ChannelMsg::ExtendedData { data, ext: 1 } => {
                        stderr.extend_from_slice(&data);
                    }
                    ChannelMsg::ExitStatus { exit_status } => exit_code = exit_status,
                    _ => {}
                }
            }

            Ok(CommandOutput {
                stdout: String::from_utf8_lossy(&stdout).into_owned(),
                stderr: String::from_utf8_lossy(&stderr).into_owned(),
                exit_code,
            })
        })
        .await
        .map_err(|_| SshError::Timeout)?
    }
}

async fn open_connection(
    target: &SshTarget,
    connect_timeout: Duration,
) -> Result<(Handle<ClientHandler>, String), SshError> {
    if target.host.trim().is_empty() || target.username.trim().is_empty() {
        return Err(SshError::Connection(
            "адрес сервера и имя пользователя не могут быть пустыми".into(),
        ));
    }

    let observed_fingerprint = Arc::new(Mutex::new(None));
    let fingerprint_mismatch = Arc::new(Mutex::new(false));

    let handler = ClientHandler {
        expected_fingerprint: target.expected_fingerprint.clone(),
        observed_fingerprint: Arc::clone(&observed_fingerprint),
        fingerprint_mismatch: Arc::clone(&fingerprint_mismatch),
    };

    let config = Arc::new(client::Config {
        inactivity_timeout: Some(Duration::from_secs(60)),
        ..Default::default()
    });

    let address = (target.host.as_str(), target.port);
    let handle = match timeout(connect_timeout, client::connect(config, address, handler)).await {
        Ok(Ok(handle)) => handle,
        Ok(Err(err)) => {
            if fingerprint_mismatch
                .lock()
                .map(|flag| *flag)
                .unwrap_or(false)
            {
                return Err(SshError::FingerprintMismatch);
            }
            return Err(SshError::Connection(err.to_string()));
        }
        Err(_) => return Err(SshError::Timeout),
    };

    let fingerprint = observed_fingerprint
        .lock()
        .ok()
        .and_then(|guard| guard.clone())
        .unwrap_or_default();

    Ok((handle, fingerprint))
}

pub fn shell_quote(value: &str) -> String {
    let escaped = value.replace('\'', "'\"'\"'");
    format!("'{escaped}'")
}

pub fn build_install_key_script(public_key_openssh: &str) -> String {
    let encoded = STANDARD.encode(public_key_openssh.trim());
    format!(
        "set -e; umask 077; mkdir -p ~/.ssh; chmod 700 ~/.ssh; touch ~/.ssh/authorized_keys; chmod 600 ~/.ssh/authorized_keys; KEY=$(printf '%s' {encoded} | base64 -d); grep -qxF \"$KEY\" ~/.ssh/authorized_keys || printf '%s\\n' \"$KEY\" >> ~/.ssh/authorized_keys"
    )
}

pub fn build_remove_key_script(public_key_openssh: &str) -> String {
    let encoded = STANDARD.encode(public_key_openssh.trim());
    format!(
        "set -e; [ -f ~/.ssh/authorized_keys ] || exit 0; umask 077; KEY=$(printf '%s' {encoded} | base64 -d); TMP=$(mktemp ~/.ssh/.ak.XXXXXX); grep -vxF \"$KEY\" ~/.ssh/authorized_keys > \"$TMP\" || true; chmod 600 \"$TMP\"; mv -f \"$TMP\" ~/.ssh/authorized_keys"
    )
}

pub fn build_atomic_write_script(remote_path: &str, content: &[u8], mode: &str) -> String {
    let encoded = STANDARD.encode(content);
    let quoted_path = shell_quote(remote_path);
    let quoted_mode = shell_quote(mode);
    format!(
        "set -e; TARGET={quoted_path}; DIR=$(dirname \"$TARGET\"); mkdir -p \"$DIR\"; TMP=$(mktemp \"$DIR/.tmp.XXXXXX\"); printf '%s' {encoded} | base64 -d > \"$TMP\"; chmod {quoted_mode} \"$TMP\"; mv -f \"$TMP\" \"$TARGET\""
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_shell_special_characters() {
        assert_eq!(
            shell_quote("/etc/xray/config.json"),
            "'/etc/xray/config.json'"
        );
        assert_eq!(shell_quote("a'b; rm -rf /"), "'a'\"'\"'b; rm -rf /'");
    }

    #[test]
    fn builds_idempotent_key_install_script() {
        let script = build_install_key_script("ssh-ed25519 AAAA test@iuo\n");
        assert!(script.contains("chmod 700 ~/.ssh"));
        assert!(script.contains("chmod 600 ~/.ssh/authorized_keys"));
        assert!(script.contains("grep -qxF"));
        assert!(script.contains(&STANDARD.encode("ssh-ed25519 AAAA test@iuo")));
    }

    #[test]
    fn builds_safe_key_remove_script() {
        let script = build_remove_key_script("ssh-ed25519 AAAA test@iuo\n");
        assert!(script.contains("grep -vxF"));
        assert!(script.contains("chmod 600"));
        assert!(script.contains(&STANDARD.encode("ssh-ed25519 AAAA test@iuo")));
    }

    #[test]
    fn builds_atomic_write_script_safely() {
        let script = build_atomic_write_script("/usr/local/etc/xray/config.json", b"{}", "600");
        assert!(script.contains("mktemp"));
        assert!(script.contains("mv -f"));
        assert!(script.contains(&STANDARD.encode("{}")));
    }

    #[tokio::test]
    async fn rejects_malformed_private_key() {
        let target = SshTarget {
            host: "127.0.0.1".into(),
            port: 22,
            username: "root".into(),
            expected_fingerprint: None,
        };
        let err =
            SshSession::connect_with_private_key(&target, "not-a-key", Duration::from_secs(2))
                .await
                .err()
                .unwrap();
        assert!(matches!(err, SshError::InvalidKey(_)));
    }

    #[tokio::test]
    async fn rejects_empty_host_without_hanging() {
        let target = SshTarget {
            host: "   ".into(),
            port: 22,
            username: "root".into(),
            expected_fingerprint: None,
        };
        let err = SshSession::connect_with_password(&target, "secret", Duration::from_secs(2))
            .await
            .err()
            .unwrap();
        assert!(matches!(err, SshError::Connection(_)));
    }
}

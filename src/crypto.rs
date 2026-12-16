use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use rand::RngCore;
use rand::rngs::OsRng;
use ssh_key::{Algorithm, LineEnding, PrivateKey};
use thiserror::Error;

const NONCE_LEN: usize = 12;

#[derive(Debug, Error)]
pub enum CryptoError {
    #[error("ошибка шифрования данных")]
    EncryptFailed,
    #[error("ошибка расшифровки данных")]
    DecryptFailed,
    #[error("некорректный формат зашифрованных данных")]
    InvalidCiphertext,
    #[error("ошибка генерации SSH-ключа: {0}")]
    KeyGeneration(String),
}

#[derive(Clone)]
pub struct Crypto {
    cipher: Aes256Gcm,
}

#[derive(Debug, Clone)]
pub struct SshKeyPair {
    pub private_openssh: String,
    pub public_openssh: String,
}

impl Crypto {
    pub fn new(master_key: &[u8; 32]) -> Self {
        let cipher = Aes256Gcm::new(master_key.into());
        Self { cipher }
    }

    pub fn encrypt(&self, plaintext: &str) -> Result<String, CryptoError> {
        let mut nonce_bytes = [0u8; NONCE_LEN];
        OsRng.fill_bytes(&mut nonce_bytes);
        let nonce = Nonce::from_slice(&nonce_bytes);
        let ciphertext = self
            .cipher
            .encrypt(nonce, plaintext.as_bytes())
            .map_err(|_| CryptoError::EncryptFailed)?;

        let mut combined = Vec::with_capacity(NONCE_LEN + ciphertext.len());
        combined.extend_from_slice(&nonce_bytes);
        combined.extend_from_slice(&ciphertext);
        Ok(STANDARD.encode(combined))
    }

    pub fn decrypt(&self, encoded: &str) -> Result<String, CryptoError> {
        let combined = STANDARD
            .decode(encoded.trim())
            .map_err(|_| CryptoError::InvalidCiphertext)?;
        if combined.len() <= NONCE_LEN {
            return Err(CryptoError::InvalidCiphertext);
        }
        let (nonce_bytes, ciphertext) = combined.split_at(NONCE_LEN);
        let nonce = Nonce::from_slice(nonce_bytes);
        let plaintext = self
            .cipher
            .decrypt(nonce, ciphertext)
            .map_err(|_| CryptoError::DecryptFailed)?;
        String::from_utf8(plaintext).map_err(|_| CryptoError::DecryptFailed)
    }

    pub fn generate_ed25519_keypair(comment: &str) -> Result<SshKeyPair, CryptoError> {
        let mut key = PrivateKey::random(&mut OsRng, Algorithm::Ed25519)
            .map_err(|err| CryptoError::KeyGeneration(err.to_string()))?;
        key.set_comment(comment);
        let private_openssh = key
            .to_openssh(LineEnding::LF)
            .map_err(|err| CryptoError::KeyGeneration(err.to_string()))?
            .to_string();
        let public_openssh = key
            .public_key()
            .to_openssh()
            .map_err(|err| CryptoError::KeyGeneration(err.to_string()))?;
        Ok(SshKeyPair {
            private_openssh,
            public_openssh,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypts_and_decrypts_roundtrip() {
        let crypto = Crypto::new(&[0x42; 32]);
        let secret = "super-secret-private-key";
        let encrypted = crypto.encrypt(secret).unwrap();
        assert_ne!(encrypted, secret);
        assert_eq!(crypto.decrypt(&encrypted).unwrap(), secret);
    }

    #[test]
    fn fails_decrypt_with_wrong_key() {
        let crypto_a = Crypto::new(&[0x11; 32]);
        let crypto_b = Crypto::new(&[0x22; 32]);
        let encrypted = crypto_a.encrypt("secret").unwrap();
        assert!(matches!(
            crypto_b.decrypt(&encrypted),
            Err(CryptoError::DecryptFailed)
        ));
    }

    #[test]
    fn rejects_malformed_ciphertext() {
        let crypto = Crypto::new(&[0x33; 32]);
        assert!(matches!(
            crypto.decrypt("not-base64!!!"),
            Err(CryptoError::InvalidCiphertext)
        ));
        assert!(matches!(
            crypto.decrypt(&STANDARD.encode([1u8, 2, 3])),
            Err(CryptoError::InvalidCiphertext)
        ));
    }

    #[test]
    fn generates_valid_ed25519_keypair() {
        let pair = Crypto::generate_ed25519_keypair("vps-vpn-bot").unwrap();
        assert!(pair.private_openssh.contains("BEGIN OPENSSH PRIVATE KEY"));
        assert!(pair.public_openssh.starts_with("ssh-ed25519 "));
        assert!(pair.public_openssh.ends_with("vps-vpn-bot"));
    }
}

use serde_json::{Value, json};
use std::fs;
use std::io::{Cursor, Read};
use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;
use thiserror::Error;
use zip::ZipArchive;

pub const SINGBOX_VERSION: &str = "1.11.15";

#[derive(Debug, Error)]
pub enum SingBoxError {
    #[error("Failed to download sing-box TUN engine: {0}")]
    Download(String),
    #[error("Failed to extract sing-box binary: {0}")]
    Extract(String),
    #[error("Failed to start TUN mode: {0}")]
    Start(String),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON error: {0}")]
    Serde(#[from] serde_json::Error),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SplitMode {
    Bypass,
    Only,
}

impl SplitMode {
    pub fn parse(raw: &str) -> Self {
        if raw.trim().eq_ignore_ascii_case("only") {
            Self::Only
        } else {
            Self::Bypass
        }
    }
}

pub fn singbox_release_asset_name() -> Result<String, SingBoxError> {
    let suffix = match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => "darwin-arm64.tar.gz",
        ("macos", "x86_64") => "darwin-amd64.tar.gz",
        ("windows", "x86_64") => "windows-amd64.zip",
        ("windows", "aarch64") => "windows-arm64.zip",
        ("linux", "x86_64") => "linux-amd64.tar.gz",
        ("linux", "aarch64") => "linux-arm64.tar.gz",
        (os, arch) => {
            return Err(SingBoxError::Download(format!(
                "unsupported platform {os}/{arch}"
            )));
        }
    };
    Ok(format!("sing-box-{SINGBOX_VERSION}-{suffix}"))
}

fn singbox_binary_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "sing-box.exe"
    } else {
        "sing-box"
    }
}

pub async fn ensure_local_singbox(data_dir: &Path) -> Result<PathBuf, SingBoxError> {
    let bin_dir = data_dir.join("bin");
    fs::create_dir_all(&bin_dir)?;
    let bin_path = bin_dir.join(singbox_binary_name());

    if bin_path.is_file() {
        let ok = Command::new(&bin_path)
            .arg("version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
        if ok {
            return Ok(bin_path);
        }
    }

    let asset = singbox_release_asset_name()?;
    let url = format!(
        "https://github.com/SagerNet/sing-box/releases/download/v{SINGBOX_VERSION}/{asset}"
    );
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .user_agent("iuo-desktop")
        .build()
        .map_err(|e| SingBoxError::Download(e.to_string()))?;

    let resp = http
        .get(&url)
        .send()
        .await
        .map_err(|e| SingBoxError::Download(e.to_string()))?;
    if !resp.status().is_success() {
        return Err(SingBoxError::Download(format!("HTTP {}", resp.status())));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| SingBoxError::Download(e.to_string()))?;

    if asset.ends_with(".zip") {
        let extracted = extract_from_zip(&bytes, singbox_binary_name())?;
        let tmp = bin_dir.join("sing-box.tmp");
        fs::write(&tmp, &extracted)?;
        fs::rename(&tmp, &bin_path)?;
    } else {
        let archive_path = bin_dir.join(&asset);
        let extract_dir = bin_dir.join("singbox-extract");
        let _ = fs::remove_dir_all(&extract_dir);
        fs::create_dir_all(&extract_dir)?;
        fs::write(&archive_path, &bytes)?;

        let status = Command::new("tar")
            .args([
                "-xzf",
                &archive_path.to_string_lossy(),
                "-C",
                &extract_dir.to_string_lossy(),
            ])
            .status()
            .map_err(|e| SingBoxError::Extract(e.to_string()))?;
        let _ = fs::remove_file(&archive_path);
        if !status.success() {
            let _ = fs::remove_dir_all(&extract_dir);
            return Err(SingBoxError::Extract("tar extraction failed".into()));
        }

        let extracted_bin = find_file_recursive(&extract_dir, singbox_binary_name())
            .ok_or_else(|| SingBoxError::Extract("sing-box binary not found in archive".into()))?;
        fs::copy(&extracted_bin, &bin_path)?;
        set_executable(&bin_path)?;
        let _ = fs::remove_dir_all(&extract_dir);
    }

    Ok(bin_path)
}

fn find_file_recursive(dir: &Path, target: &str) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() && path.file_name().and_then(|n| n.to_str()) == Some(target) {
            return Some(path);
        }
        if path.is_dir()
            && let Some(found) = find_file_recursive(&path, target)
        {
            return Some(found);
        }
    }
    None
}

fn extract_from_zip(bytes: &[u8], target: &str) -> Result<Vec<u8>, SingBoxError> {
    let mut archive =
        ZipArchive::new(Cursor::new(bytes)).map_err(|e| SingBoxError::Extract(e.to_string()))?;
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| SingBoxError::Extract(e.to_string()))?;
        let name = entry.name().rsplit('/').next().unwrap_or(entry.name());
        if name.eq_ignore_ascii_case(target) {
            let mut out = Vec::new();
            entry
                .read_to_end(&mut out)
                .map_err(|e| SingBoxError::Extract(e.to_string()))?;
            return Ok(out);
        }
    }
    Err(SingBoxError::Extract(format!("{target} not found in zip")))
}

#[cfg(unix)]
fn set_executable(path: &Path) -> Result<(), SingBoxError> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(0o755))?;
    Ok(())
}

#[cfg(not(unix))]
fn set_executable(_path: &Path) -> Result<(), SingBoxError> {
    Ok(())
}

pub fn normalize_domain_suffix(raw: &str) -> Option<String> {
    let trimmed = raw
        .trim()
        .to_lowercase()
        .trim_start_matches("http://")
        .trim_start_matches("https://")
        .split('/')
        .next()
        .unwrap_or("")
        .trim_start_matches("*.")
        .trim_start_matches('.')
        .to_string();
    if trimmed.is_empty() || trimmed.contains(char::is_whitespace) {
        None
    } else {
        Some(trimmed)
    }
}

fn escape_regex(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 8);
    for ch in input.chars() {
        if matches!(
            ch,
            '\\' | '.' | '+' | '*' | '?' | '(' | ')' | '|' | '[' | ']' | '{' | '}' | '^' | '$'
        ) {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

pub fn build_singbox_tun_config_json(
    socks_port: u16,
    server_host: &str,
    split_mode: SplitMode,
    app_rules: &[String],
    domain_rules: &[String],
) -> Result<String, SingBoxError> {
    let mut route_rules: Vec<Value> = vec![
        json!({ "action": "sniff" }),
        json!({ "protocol": "dns", "action": "hijack-dns" }),
        json!({ "ip_is_private": true, "outbound": "direct" }),
        json!({
            "process_name": ["xray", "xray.exe", "iuo", "iuo.exe", "sing-box", "sing-box.exe"],
            "outbound": "direct"
        }),
    ];

    let trimmed_host = server_host.trim();
    if !trimmed_host.is_empty() {
        if let Ok(ip) = trimmed_host.parse::<IpAddr>() {
            let cidr = match ip {
                IpAddr::V4(v4) => format!("{v4}/32"),
                IpAddr::V6(v6) => format!("{v6}/128"),
            };
            route_rules.push(json!({ "ip_cidr": [cidr], "outbound": "direct" }));
        } else {
            route_rules.push(json!({ "domain": [trimmed_host], "outbound": "direct" }));
        }
    }

    let matched_outbound = match split_mode {
        SplitMode::Bypass => "direct",
        SplitMode::Only => "proxy",
    };
    let final_outbound = match split_mode {
        SplitMode::Bypass => "proxy",
        SplitMode::Only => "direct",
    };

    let mut path_regexes = Vec::new();
    let mut proc_names = Vec::new();
    for app in app_rules {
        let trimmed = app.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.ends_with(".app") || trimmed.contains('/') {
            path_regexes.push(format!("(?i){}(/|$)", escape_regex(trimmed)));
        } else {
            proc_names.push(trimmed.to_string());
        }
    }

    if !path_regexes.is_empty() {
        route_rules.push(json!({
            "process_path_regex": path_regexes,
            "outbound": matched_outbound
        }));
    }
    if !proc_names.is_empty() {
        route_rules.push(json!({
            "process_name": proc_names,
            "outbound": matched_outbound
        }));
    }

    let suffixes: Vec<String> = domain_rules
        .iter()
        .filter_map(|d| normalize_domain_suffix(d))
        .collect();
    if !suffixes.is_empty() {
        route_rules.push(json!({
            "domain_suffix": suffixes,
            "outbound": matched_outbound
        }));
    }

    let mut dns_rules = vec![json!({ "outbound": "any", "server": "dns-local" })];
    if !suffixes.is_empty() && split_mode == SplitMode::Bypass {
        dns_rules.push(json!({
            "domain_suffix": suffixes,
            "server": "dns-local"
        }));
    }

    let config = json!({
        "log": {
            "level": "warn",
            "timestamp": true
        },
        "dns": {
            "servers": [
                {
                    "tag": "dns-remote",
                    "address": "tcp://1.1.1.1",
                    "detour": "proxy"
                },
                {
                    "tag": "dns-local",
                    "address": "local",
                    "detour": "direct"
                }
            ],
            "rules": dns_rules,
            "final": if split_mode == SplitMode::Bypass { "dns-remote" } else { "dns-local" },
            "strategy": "prefer_ipv4"
        },
        "inbounds": [
            {
                "type": "tun",
                "tag": "tun-in",
                "address": ["172.19.0.1/30"],
                "auto_route": true,
                "strict_route": false,
                "stack": "mixed"
            }
        ],
        "outbounds": [
            {
                "type": "socks",
                "tag": "proxy",
                "server": "127.0.0.1",
                "server_port": socks_port,
                "version": "5"
            },
            {
                "type": "direct",
                "tag": "direct"
            }
        ],
        "route": {
            "rules": route_rules,
            "final": final_outbound,
            "auto_detect_interface": true
        }
    });

    Ok(serde_json::to_string_pretty(&config)?)
}

pub fn start_tun_elevated(
    bin_path: &Path,
    config_path: &Path,
    pid_path: &Path,
    log_path: &Path,
) -> Result<(), SingBoxError> {
    start_platform_tun(bin_path, config_path, pid_path, log_path)
}

pub fn stop_tun_elevated(pid_path: &Path) {
    stop_platform_tun(pid_path);
}

#[cfg(target_os = "macos")]
fn start_platform_tun(
    bin_path: &Path,
    config_path: &Path,
    pid_path: &Path,
    log_path: &Path,
) -> Result<(), SingBoxError> {
    let bin = bin_path.to_string_lossy().replace('\'', "'\\''");
    let cfg = config_path.to_string_lossy().replace('\'', "'\\''");
    let pid = pid_path.to_string_lossy().replace('\'', "'\\''");
    let log = log_path.to_string_lossy().replace('\'', "'\\''");
    let shell_cmd = format!(
        "'{bin}' check -c '{cfg}' && if [ -f '{pid}' ]; then kill $(cat '{pid}') 2>/dev/null || true; rm -f '{pid}'; fi; nohup '{bin}' run -c '{cfg}' > '{log}' 2>&1 </dev/null & echo $! > '{pid}'; sleep 0.6; kill -0 $(cat '{pid}')"
    );
    let escaped = shell_cmd.replace('\\', "\\\\").replace('"', "\\\"");
    let apple_script = format!("do shell script \"{escaped}\" with administrator privileges");
    let out = Command::new("osascript")
        .args(["-e", &apple_script])
        .output()
        .map_err(|e| SingBoxError::Start(e.to_string()))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(SingBoxError::Start(if stderr.is_empty() {
            "Administrator permission denied or TUN failed to start".to_string()
        } else {
            stderr
        }));
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn stop_platform_tun(pid_path: &Path) {
    let Ok(pid_raw) = fs::read_to_string(pid_path) else {
        return;
    };
    let pid = pid_raw.trim();
    if pid.is_empty() || !pid.chars().all(|c| c.is_ascii_digit()) {
        let _ = fs::remove_file(pid_path);
        return;
    }
    let alive = Command::new("ps")
        .args(["-p", pid, "-o", "pid="])
        .output()
        .map(|o| o.status.success() && !String::from_utf8_lossy(&o.stdout).trim().is_empty())
        .unwrap_or(false);
    if !alive {
        let _ = fs::remove_file(pid_path);
        return;
    }
    let path_str = pid_path.to_string_lossy().replace('\'', "'\\''");
    let shell_cmd = format!("kill {pid} 2>/dev/null || true; rm -f '{path_str}'");
    let escaped = shell_cmd.replace('\\', "\\\\").replace('"', "\\\"");
    let apple_script = format!("do shell script \"{escaped}\" with administrator privileges");
    let _ = Command::new("osascript")
        .args(["-e", &apple_script])
        .status();
}

#[cfg(target_os = "windows")]
fn start_platform_tun(
    bin_path: &Path,
    config_path: &Path,
    pid_path: &Path,
    _log_path: &Path,
) -> Result<(), SingBoxError> {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let bin = bin_path.to_string_lossy().replace('\'', "''");
    let cfg = config_path.to_string_lossy().replace('\'', "''");
    let pid = pid_path.to_string_lossy().replace('\'', "''");
    let script = format!(
        "$p = Start-Process -FilePath '{bin}' -ArgumentList @('run','-c','{cfg}') -Verb RunAs -WindowStyle Hidden -PassThru; $p.Id | Out-File -FilePath '{pid}' -Encoding ascii"
    );
    let out = Command::new("powershell")
        .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| SingBoxError::Start(e.to_string()))?;
    if !out.status.success() {
        return Err(SingBoxError::Start(
            String::from_utf8_lossy(&out.stderr).trim().to_string(),
        ));
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn stop_platform_tun(pid_path: &Path) {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let Ok(pid_raw) = fs::read_to_string(pid_path) else {
        return;
    };
    let pid = pid_raw.trim();
    if !pid.is_empty() && pid.chars().all(|c| c.is_ascii_digit()) {
        let ok = Command::new("taskkill")
            .args(["/PID", pid, "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if !ok {
            let ps_cmd = format!(
                "Start-Process -FilePath 'taskkill' -ArgumentList @('/PID','{pid}','/F') -Verb RunAs -WindowStyle Hidden -Wait"
            );
            let _ = Command::new("powershell")
                .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps_cmd])
                .creation_flags(CREATE_NO_WINDOW)
                .status();
        }
    }
    let _ = fs::remove_file(pid_path);
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn start_platform_tun(
    bin_path: &Path,
    config_path: &Path,
    pid_path: &Path,
    log_path: &Path,
) -> Result<(), SingBoxError> {
    let bin = bin_path.to_string_lossy().replace('\'', "'\\''");
    let cfg = config_path.to_string_lossy().replace('\'', "'\\''");
    let pid = pid_path.to_string_lossy().replace('\'', "'\\''");
    let log = log_path.to_string_lossy().replace('\'', "'\\''");
    let cmd = format!("nohup '{bin}' run -c '{cfg}' > '{log}' 2>&1 & echo $! > '{pid}'");
    let out = Command::new("pkexec")
        .args(["sh", "-c", &cmd])
        .output()
        .map_err(|e| SingBoxError::Start(e.to_string()))?;
    if !out.status.success() {
        return Err(SingBoxError::Start(
            String::from_utf8_lossy(&out.stderr).trim().to_string(),
        ));
    }
    Ok(())
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn stop_platform_tun(pid_path: &Path) {
    let Ok(pid_raw) = fs::read_to_string(pid_path) else {
        return;
    };
    let pid = pid_raw.trim();
    if !pid.is_empty() && pid.chars().all(|c| c.is_ascii_digit()) {
        let _ = Command::new("pkexec").args(["kill", pid]).status();
    }
    let _ = fs::remove_file(pid_path);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_domain_suffixes_cleanly() {
        assert_eq!(normalize_domain_suffix(".ru"), Some("ru".to_string()));
        assert_eq!(
            normalize_domain_suffix("https://*.discord.com/app"),
            Some("discord.com".to_string())
        );
        assert_eq!(normalize_domain_suffix("   "), None);
    }

    #[test]
    fn builds_singbox_tun_config_with_apps_and_domains() {
        let raw = build_singbox_tun_config_json(
            10808,
            "193.106.220.4",
            SplitMode::Bypass,
            &["/Applications/Discord.app".into(), "chrome.exe".into()],
            &[".ru".into(), "yandex.ru".into()],
        )
        .unwrap();
        let parsed: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(parsed["inbounds"][0]["type"], "tun");
        assert_eq!(parsed["outbounds"][0]["type"], "socks");
        assert_eq!(parsed["route"]["final"], "proxy");
        let rules = parsed["route"]["rules"].as_array().unwrap();
        let has_discord_regex = rules.iter().any(|r| {
            r.get("process_path_regex")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .any(|v| v.as_str().unwrap_or("").contains("Discord\\.app"))
                })
                .unwrap_or(false)
        });
        assert!(has_discord_regex);
        assert!(raw.contains("chrome.exe"));
        assert!(raw.contains("\"ru\""));
    }

    #[test]
    fn resolves_singbox_release_asset_name() {
        let asset = singbox_release_asset_name().unwrap();
        assert!(asset.starts_with(&format!("sing-box-{SINGBOX_VERSION}-")));
    }
}

use serde::Serialize;
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
pub struct InstalledApp {
    pub name: String,
    pub value: String,
}

pub fn list_installed_apps() -> Vec<InstalledApp> {
    scan_platform_apps()
}

#[cfg(target_os = "macos")]
fn scan_platform_apps() -> Vec<InstalledApp> {
    let mut found: BTreeMap<String, String> = BTreeMap::new();
    let mut roots = vec![
        std::path::PathBuf::from("/Applications"),
        std::path::PathBuf::from("/System/Applications"),
    ];
    if let Ok(home) = std::env::var("HOME") {
        roots.push(std::path::PathBuf::from(home).join("Applications"));
    }

    for root in roots {
        scan_macos_dir(&root, 0, &mut found);
    }

    found
        .into_iter()
        .map(|(name, value)| InstalledApp { name, value })
        .collect()
}

#[cfg(target_os = "macos")]
fn scan_macos_dir(dir: &Path, depth: u8, found: &mut BTreeMap<String, String>) {
    if depth > 2 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if let Some(stem) = file_name.strip_suffix(".app") {
            if !stem.is_empty() && stem != "iuo" {
                found
                    .entry(stem.to_string())
                    .or_insert_with(|| path.to_string_lossy().to_string());
            }
        } else if depth < 1 && !file_name.starts_with('.') {
            scan_macos_dir(&path, depth + 1, found);
        }
    }
}

#[cfg(target_os = "windows")]
fn scan_platform_apps() -> Vec<InstalledApp> {
    let mut found: BTreeMap<String, String> = BTreeMap::new();
    let mut roots = Vec::new();
    for env_key in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
        if let Ok(val) = std::env::var(env_key) {
            roots.push(std::path::PathBuf::from(val));
        }
    }
    for root in roots {
        scan_windows_dir(&root, 0, &mut found);
    }
    found
        .into_iter()
        .map(|(name, value)| InstalledApp { name, value })
        .collect()
}

#[cfg(target_os = "windows")]
fn scan_windows_dir(dir: &Path, depth: u8, found: &mut BTreeMap<String, String>) {
    if depth > 2 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            scan_windows_dir(&path, depth + 1, found);
            continue;
        }
        let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let lower = file_name.to_lowercase();
        if !lower.ends_with(".exe")
            || lower.contains("unins")
            || lower.contains("update")
            || lower.contains("crash")
            || lower.contains("setup")
            || lower == "iuo.exe"
        {
            continue;
        }
        let display = file_name.trim_end_matches(".exe").trim_end_matches(".EXE");
        if !display.is_empty() {
            found
                .entry(display.to_string())
                .or_insert_with(|| file_name.to_string());
        }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn scan_platform_apps() -> Vec<InstalledApp> {
    let mut found: BTreeMap<String, String> = BTreeMap::new();
    let dir = Path::new("/usr/share/applications");
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("desktop") {
                continue;
            }
            let Ok(content) = fs::read_to_string(&path) else {
                continue;
            };
            let mut name = None;
            let mut exec = None;
            for line in content.lines() {
                if name.is_none()
                    && let Some(v) = line.strip_prefix("Name=")
                {
                    name = Some(v.trim().to_string());
                } else if exec.is_none()
                    && let Some(v) = line.strip_prefix("Exec=")
                {
                    let bin = v
                        .split_whitespace()
                        .next()
                        .unwrap_or("")
                        .rsplit('/')
                        .next()
                        .unwrap_or("");
                    if !bin.is_empty() {
                        exec = Some(bin.to_string());
                    }
                }
            }
            if let (Some(n), Some(e)) = (name, exec) {
                found.entry(n).or_insert(e);
            }
        }
    }
    found
        .into_iter()
        .map(|(name, value)| InstalledApp { name, value })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scans_installed_apps_without_panicking() {
        let apps = list_installed_apps();
        assert!(apps.len() < 10_000);
    }
}

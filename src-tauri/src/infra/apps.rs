use serde::Serialize;
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
pub struct InstalledApp {
    pub name: String,
    pub value: String,
    pub icon_data_url: Option<String>,
}

pub fn list_installed_apps() -> Vec<InstalledApp> {
    scan_platform_apps()
}

#[cfg(any(target_os = "macos", test))]
pub fn extract_png_from_icns(bytes: &[u8]) -> Option<Vec<u8>> {
    if bytes.len() < 16 || &bytes[0..4] != b"icns" {
        return None;
    }

    const PNG_MAGIC: &[u8] = b"\x89PNG\r\n\x1a\n";
    const PREFERRED_TAGS: [&[u8; 4]; 8] = [
        b"ic12", b"icp6", b"ic07", b"ic11", b"icp5", b"ic13", b"ic08", b"ic09",
    ];

    let mut chunks: Vec<([u8; 4], &[u8])> = Vec::new();
    let mut offset = 8usize;
    while offset + 8 <= bytes.len() {
        let tag: [u8; 4] = bytes[offset..offset + 4].try_into().ok()?;
        let size = u32::from_be_bytes(bytes[offset + 4..offset + 8].try_into().ok()?) as usize;
        if size < 8 || offset + size > bytes.len() {
            break;
        }
        let body = &bytes[offset + 8..offset + size];
        if body.len() >= PNG_MAGIC.len() && &body[0..PNG_MAGIC.len()] == PNG_MAGIC {
            chunks.push((tag, body));
        }
        offset += size;
    }

    for preferred in PREFERRED_TAGS {
        if let Some((_, body)) = chunks.iter().find(|(tag, _)| tag == preferred) {
            return Some(body.to_vec());
        }
    }

    chunks
        .into_iter()
        .filter(|(_, body)| body.len() <= 220_000)
        .min_by_key(|(_, body)| body.len())
        .map(|(_, body)| body.to_vec())
}

#[cfg(target_os = "macos")]
fn encode_macos_app_icon(app_path: &Path) -> Option<String> {
    use base64::Engine;
    use base64::engine::general_purpose::STANDARD;

    let resources = app_path.join("Contents").join("Resources");
    if !resources.is_dir() {
        return None;
    }

    let mut candidates: Vec<std::path::PathBuf> = Vec::new();
    let info_plist = app_path.join("Contents").join("Info.plist");
    if let Ok(plist_text) = fs::read_to_string(&info_plist)
        && let Some(icon_name) = parse_plist_string_value(&plist_text, "CFBundleIconFile")
    {
        let file_name = if icon_name.ends_with(".icns") {
            icon_name
        } else {
            format!("{icon_name}.icns")
        };
        candidates.push(resources.join(file_name));
    }

    if let Some(stem) = app_path.file_stem().and_then(|s| s.to_str()) {
        candidates.push(resources.join(format!("{stem}.icns")));
        candidates.push(resources.join(format!("{}.icns", stem.to_lowercase())));
    }
    for common in [
        "AppIcon.icns",
        "AppIconUpdated.icns",
        "electron.icns",
        "app.icns",
        "icon.icns",
    ] {
        candidates.push(resources.join(common));
    }

    if let Ok(entries) = fs::read_dir(&resources) {
        let mut fallback_icns: Vec<std::path::PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.extension()
                    .and_then(|e| e.to_str())
                    .map(|ext| ext.eq_ignore_ascii_case("icns"))
                    .unwrap_or(false)
            })
            .collect();
        fallback_icns.sort_by_key(|p| {
            let lower = p
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_lowercase();
            let penalty = if lower.contains("doc") || lower.contains("file") {
                2
            } else if lower.contains("app") || lower.contains("icon") {
                0
            } else {
                1
            };
            (penalty, lower)
        });
        candidates.extend(fallback_icns);
    }

    for candidate in candidates {
        let Ok(bytes) = fs::read(&candidate) else {
            continue;
        };
        if let Some(png) = extract_png_from_icns(&bytes) {
            return Some(format!("data:image/png;base64,{}", STANDARD.encode(png)));
        }
    }

    None
}

#[cfg(target_os = "macos")]
fn parse_plist_string_value(xml: &str, key: &str) -> Option<String> {
    let needle = format!("<key>{key}</key>");
    let start = xml.find(&needle)? + needle.len();
    let rest = &xml[start..];
    let str_open = rest.find("<string>")? + "<string>".len();
    let after_open = &rest[str_open..];
    let str_close = after_open.find("</string>")?;
    let val = after_open[..str_close].trim();
    if val.is_empty() {
        None
    } else {
        Some(val.to_string())
    }
}

#[cfg(target_os = "macos")]
const ALLOWED_SYSTEM_APPS: &[&str] = &[
    "App Store",
    "Calendar",
    "FaceTime",
    "Mail",
    "Maps",
    "Messages",
    "Music",
    "News",
    "Notes",
    "Photos",
    "Podcasts",
    "Reminders",
    "Safari",
    "TV",
    "Weather",
];

#[cfg(target_os = "macos")]
fn scan_platform_apps() -> Vec<InstalledApp> {
    let mut found: BTreeMap<String, String> = BTreeMap::new();
    let mut user_roots = vec![std::path::PathBuf::from("/Applications")];
    if let Ok(home) = std::env::var("HOME") {
        user_roots.push(std::path::PathBuf::from(home).join("Applications"));
    }

    for root in user_roots {
        scan_macos_dir(&root, 0, &mut found);
    }

    let sys_root = Path::new("/System/Applications");
    for allowed in ALLOWED_SYSTEM_APPS {
        let candidate = sys_root.join(format!("{allowed}.app"));
        if candidate.is_dir() {
            found
                .entry((*allowed).to_string())
                .or_insert_with(|| candidate.to_string_lossy().to_string());
        }
    }

    found
        .into_iter()
        .map(|(name, value)| {
            let icon_data_url = encode_macos_app_icon(Path::new(&value));
            InstalledApp {
                name,
                value,
                icon_data_url,
            }
        })
        .collect()
}

#[cfg(target_os = "macos")]
fn scan_macos_dir(dir: &Path, depth: u8, found: &mut BTreeMap<String, String>) {
    if depth > 1 {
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
        } else if depth < 1
            && !file_name.starts_with('.')
            && !file_name.eq_ignore_ascii_case("Utilities")
        {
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
        .map(|(name, value)| InstalledApp {
            name,
            value,
            icon_data_url: None,
        })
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
        .map(|(name, value)| InstalledApp {
            name,
            value,
            icon_data_url: None,
        })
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

    #[test]
    fn extracts_preferred_png_chunk_from_icns() {
        let fake_png = b"\x89PNG\r\n\x1a\nPAYLOAD";
        let chunk_len = (8 + fake_png.len()) as u32;
        let total_len = 8 + chunk_len;
        let mut buf = Vec::new();
        buf.extend_from_slice(b"icns");
        buf.extend_from_slice(&total_len.to_be_bytes());
        buf.extend_from_slice(b"ic12");
        buf.extend_from_slice(&chunk_len.to_be_bytes());
        buf.extend_from_slice(fake_png);

        let extracted = extract_png_from_icns(&buf).unwrap();
        assert_eq!(extracted, fake_png);
    }
}

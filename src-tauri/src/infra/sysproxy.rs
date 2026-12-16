#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
use std::process::Command;

pub fn enable_system_proxy(host: &str, http_port: u16, socks_port: u16) -> Result<(), String> {
    enable_platform_proxy(host, http_port, socks_port)
}

pub fn disable_system_proxy() -> Result<(), String> {
    disable_platform_proxy()
}

#[cfg(any(target_os = "macos", test))]
pub fn parse_macos_network_services(raw: &str) -> Vec<String> {
    raw.lines()
        .skip(1)
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('*'))
        .map(ToString::to_string)
        .collect()
}

#[cfg(target_os = "macos")]
fn enable_platform_proxy(host: &str, http_port: u16, socks_port: u16) -> Result<(), String> {
    let services = list_macos_services()?;
    if services.is_empty() {
        return Err("No active macOS network services found".to_string());
    }
    let http_str = http_port.to_string();
    let socks_str = socks_port.to_string();
    let mut configured = 0usize;

    for service in services {
        let web = Command::new("networksetup")
            .args(["-setwebproxy", &service, host, &http_str])
            .status();
        let secure = Command::new("networksetup")
            .args(["-setsecurewebproxy", &service, host, &http_str])
            .status();
        let socks = Command::new("networksetup")
            .args(["-setsocksfirewallproxy", &service, host, &socks_str])
            .status();
        let _ = Command::new("networksetup")
            .args([
                "-setproxybypassdomains",
                &service,
                "127.0.0.1",
                "localhost",
                "*.local",
                "10.0.0.0/8",
                "172.16.0.0/12",
                "192.168.0.0/16",
            ])
            .status();

        if web.map(|s| s.success()).unwrap_or(false)
            || secure.map(|s| s.success()).unwrap_or(false)
            || socks.map(|s| s.success()).unwrap_or(false)
        {
            configured += 1;
        }
    }

    if configured == 0 {
        return Err("Failed to configure macOS system proxy".to_string());
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn disable_platform_proxy() -> Result<(), String> {
    let services = list_macos_services().unwrap_or_default();
    for service in services {
        let _ = Command::new("networksetup")
            .args(["-setwebproxystate", &service, "off"])
            .status();
        let _ = Command::new("networksetup")
            .args(["-setsecurewebproxystate", &service, "off"])
            .status();
        let _ = Command::new("networksetup")
            .args(["-setsocksfirewallproxystate", &service, "off"])
            .status();
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn list_macos_services() -> Result<Vec<String>, String> {
    let output = Command::new("networksetup")
        .arg("-listallnetworkservices")
        .output()
        .map_err(|err| format!("Failed to inspect macOS network services: {err}"))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    Ok(parse_macos_network_services(&String::from_utf8_lossy(
        &output.stdout,
    )))
}

#[cfg(target_os = "windows")]
fn enable_platform_proxy(host: &str, http_port: u16, _socks_port: u16) -> Result<(), String> {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings";
    let server = format!("{host}:{http_port}");
    let bypass = "localhost;127.*;10.*;172.16.*;192.168.*;<local>";

    for args in [
        vec![
            "add",
            key,
            "/v",
            "ProxyEnable",
            "/t",
            "REG_DWORD",
            "/d",
            "1",
            "/f",
        ],
        vec![
            "add",
            key,
            "/v",
            "ProxyServer",
            "/t",
            "REG_SZ",
            "/d",
            &server,
            "/f",
        ],
        vec![
            "add",
            key,
            "/v",
            "ProxyOverride",
            "/t",
            "REG_SZ",
            "/d",
            bypass,
            "/f",
        ],
    ] {
        let status = Command::new("reg.exe")
            .args(args)
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|err| format!("Failed to update Windows proxy registry: {err}"))?;
        if !status.success() {
            return Err("Failed to enable Windows system proxy".to_string());
        }
    }

    refresh_windows_inet();
    Ok(())
}

#[cfg(target_os = "windows")]
fn disable_platform_proxy() -> Result<(), String> {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings";
    let _ = Command::new("reg.exe")
        .args([
            "add",
            key,
            "/v",
            "ProxyEnable",
            "/t",
            "REG_DWORD",
            "/d",
            "0",
            "/f",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .status();
    refresh_windows_inet();
    Ok(())
}

#[cfg(target_os = "windows")]
fn refresh_windows_inet() {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let script = r#"Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class N{[DllImport("wininet.dll")]public static extern bool InternetSetOption(IntPtr h,int o,IntPtr b,int l);}'; [N]::InternetSetOption([IntPtr]::Zero,39,[IntPtr]::Zero,0)|Out-Null; [N]::InternetSetOption([IntPtr]::Zero,37,[IntPtr]::Zero,0)|Out-Null"#;
    let _ = Command::new("powershell")
        .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", script])
        .creation_flags(CREATE_NO_WINDOW)
        .status();
}

#[cfg(target_os = "linux")]
fn enable_platform_proxy(host: &str, http_port: u16, socks_port: u16) -> Result<(), String> {
    let http_str = http_port.to_string();
    let socks_str = socks_port.to_string();
    let _ = Command::new("gsettings")
        .args(["set", "org.gnome.system.proxy", "mode", "manual"])
        .status();
    let _ = Command::new("gsettings")
        .args(["set", "org.gnome.system.proxy.http", "host", host])
        .status();
    let _ = Command::new("gsettings")
        .args(["set", "org.gnome.system.proxy.http", "port", &http_str])
        .status();
    let _ = Command::new("gsettings")
        .args(["set", "org.gnome.system.proxy.https", "host", host])
        .status();
    let _ = Command::new("gsettings")
        .args(["set", "org.gnome.system.proxy.https", "port", &http_str])
        .status();
    let _ = Command::new("gsettings")
        .args(["set", "org.gnome.system.proxy.socks", "host", host])
        .status();
    let _ = Command::new("gsettings")
        .args(["set", "org.gnome.system.proxy.socks", "port", &socks_str])
        .status();
    Ok(())
}

#[cfg(target_os = "linux")]
fn disable_platform_proxy() -> Result<(), String> {
    let _ = Command::new("gsettings")
        .args(["set", "org.gnome.system.proxy", "mode", "none"])
        .status();
    Ok(())
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
fn enable_platform_proxy(_host: &str, _http_port: u16, _socks_port: u16) -> Result<(), String> {
    Err("System proxy is not supported on this platform".to_string())
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
fn disable_platform_proxy() -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_active_macos_network_services_only() {
        let output = "\
An asterisk (*) denotes that a network service is disabled.
Wi-Fi
*Bluetooth PAN
Thunderbolt Bridge
USB 10/100/1000 LAN
";
        let services = parse_macos_network_services(output);
        assert_eq!(
            services,
            vec!["Wi-Fi", "Thunderbolt Bridge", "USB 10/100/1000 LAN"]
        );
    }
}

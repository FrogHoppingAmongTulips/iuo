use crate::core::AppCore;
use crate::error::AppError;
use crate::infra::apps::{InstalledApp, list_installed_apps};
use crate::infra::db::SplitTunnelRuleRecord;
use serde::Serialize;
use tauri::State;

#[derive(Serialize)]
pub struct SplitRuleDto {
    pub id: i64,
    pub kind: String,
    pub value: String,
    pub display_name: String,
}

impl From<SplitTunnelRuleRecord> for SplitRuleDto {
    fn from(r: SplitTunnelRuleRecord) -> Self {
        Self {
            id: r.id,
            kind: r.kind,
            value: r.value,
            display_name: r.display_name,
        }
    }
}

#[derive(Serialize)]
pub struct SplitTunnelStateDto {
    pub enabled: bool,
    pub mode: String,
    pub use_tun: bool,
    pub rules: Vec<SplitRuleDto>,
}

#[tauri::command]
pub async fn get_split_tunnel(core: State<'_, AppCore>) -> Result<SplitTunnelStateDto, AppError> {
    let (cfg, rules) = core.get_split_tunnel_full().await?;
    Ok(SplitTunnelStateDto {
        enabled: cfg.enabled != 0,
        mode: cfg.mode,
        use_tun: cfg.use_tun != 0,
        rules: rules.into_iter().map(SplitRuleDto::from).collect(),
    })
}

#[tauri::command]
pub async fn update_split_tunnel_config(
    core: State<'_, AppCore>,
    enabled: bool,
    mode: String,
    use_tun: bool,
) -> Result<SplitTunnelStateDto, AppError> {
    core.set_split_tunnel_config(enabled, &mode, use_tun)
        .await?;
    let (cfg, rules) = core.get_split_tunnel_full().await?;
    Ok(SplitTunnelStateDto {
        enabled: cfg.enabled != 0,
        mode: cfg.mode,
        use_tun: cfg.use_tun != 0,
        rules: rules.into_iter().map(SplitRuleDto::from).collect(),
    })
}

#[tauri::command]
pub async fn add_split_tunnel_rule(
    core: State<'_, AppCore>,
    kind: String,
    value: String,
    display_name: String,
) -> Result<SplitTunnelStateDto, AppError> {
    core.add_split_tunnel_rule(&kind, &value, &display_name)
        .await?;
    let (cfg, rules) = core.get_split_tunnel_full().await?;
    Ok(SplitTunnelStateDto {
        enabled: cfg.enabled != 0,
        mode: cfg.mode,
        use_tun: cfg.use_tun != 0,
        rules: rules.into_iter().map(SplitRuleDto::from).collect(),
    })
}

#[tauri::command]
pub async fn delete_split_tunnel_rule(
    core: State<'_, AppCore>,
    rule_id: i64,
) -> Result<SplitTunnelStateDto, AppError> {
    core.delete_split_tunnel_rule(rule_id).await?;
    let (cfg, rules) = core.get_split_tunnel_full().await?;
    Ok(SplitTunnelStateDto {
        enabled: cfg.enabled != 0,
        mode: cfg.mode,
        use_tun: cfg.use_tun != 0,
        rules: rules.into_iter().map(SplitRuleDto::from).collect(),
    })
}

#[derive(Serialize)]
pub struct AppSettingsDto {
    pub language: String,
    pub mask_ips: bool,
}

#[tauri::command]
pub async fn get_app_settings(core: State<'_, AppCore>) -> Result<AppSettingsDto, AppError> {
    let rec = core.get_app_settings().await?;
    Ok(AppSettingsDto {
        language: rec.language,
        mask_ips: rec.mask_ips != 0,
    })
}

#[tauri::command]
pub async fn update_app_settings(
    core: State<'_, AppCore>,
    language: String,
    mask_ips: bool,
) -> Result<AppSettingsDto, AppError> {
    let rec = core.set_app_settings(&language, mask_ips).await?;
    Ok(AppSettingsDto {
        language: rec.language,
        mask_ips: rec.mask_ips != 0,
    })
}

#[tauri::command]
pub async fn list_desktop_apps() -> Result<Vec<InstalledApp>, AppError> {
    Ok(list_installed_apps())
}

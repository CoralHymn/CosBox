use serde::Serialize;
use tauri::{Manager, Runtime, Webview};
use tauri_plugin_updater::UpdaterExt;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMetadata {
    rid: u32,
    current_version: String,
    version: String,
    date: Option<String>,
    body: Option<String>,
    raw_json: serde_json::Value,
}

/// 从指定 Release 清单地址检查更新。
///
/// 前端会按用户所在网络选择 CNB 或 GitHub 的清单；这里仍复用 Tauri updater
/// 的签名校验、下载与安装逻辑，只覆盖清单来源。
#[tauri::command]
pub async fn check_update_from<R: Runtime>(
    webview: Webview<R>,
    endpoint: String,
) -> Result<Option<UpdateMetadata>, String> {
    let endpoint = tauri::Url::parse(&endpoint)
        .map_err(|err| format!("更新地址无效：{err}"))?;
    let updater = webview
        .updater_builder()
        .endpoints(vec![endpoint])
        .map_err(|err| err.to_string())?
        .build()
        .map_err(|err| err.to_string())?;
    let update = updater.check().await.map_err(|err| err.to_string())?;
    let Some(update) = update else {
        return Ok(None);
    };

    let rid = webview.resources_table().add(update.clone());
    Ok(Some(UpdateMetadata {
        rid,
        current_version: update.current_version,
        version: update.version,
        date: update.date.map(|value| value.to_string()),
        body: update.body,
        raw_json: update.raw_json,
    }))
}

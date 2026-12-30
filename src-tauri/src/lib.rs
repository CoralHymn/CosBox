#[cfg(target_os = "android")]
mod android_save;
mod sqlite;
#[cfg(desktop)]
mod mini_chat;
#[cfg(desktop)]
mod updater;

use tauri::Manager;

/// WebView 之外的初始化标记：用于区分首次启动与本地存档被系统清除。
const STORAGE_MARKER_FILE: &str = "storage.initialized";

#[tauri::command]
fn storage_marker_exists(app: tauri::AppHandle) -> Result<bool, String> {
  let dir = app
    .path()
    .app_data_dir()
    .map_err(|err| format!("无法获取应用数据目录：{err}"))?;
  Ok(dir.join(STORAGE_MARKER_FILE).exists())
}

#[tauri::command]
fn storage_marker_version(app: tauri::AppHandle) -> Result<Option<String>, String> {
  let dir = app
    .path()
    .app_data_dir()
    .map_err(|err| format!("无法获取应用数据目录：{err}"))?;
  let path = dir.join(STORAGE_MARKER_FILE);
  if !path.exists() {
    return Ok(None);
  }
  std::fs::read_to_string(path)
    .map(Some)
    .map_err(|err| format!("无法读取存储标记：{err}"))
}

#[tauri::command]
fn mark_storage_initialized(app: tauri::AppHandle) -> Result<(), String> {
  let dir = app
    .path()
    .app_data_dir()
    .map_err(|err| format!("无法获取应用数据目录：{err}"))?;
  std::fs::create_dir_all(&dir).map_err(|err| format!("无法创建应用数据目录：{err}"))?;
  std::fs::write(dir.join(STORAGE_MARKER_FILE), b"cosbox-storage-v2")
    .map_err(|err| format!("无法写入存储标记：{err}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    // HTTP 插件：LLM / 搜索请求从 Rust 侧发出，绕过 WebView CORS（D109）。
    .plugin(tauri_plugin_http::init())
    .plugin(sqlite::plugin())
    .invoke_handler(tauri::generate_handler![
      save_to_downloads,
      install_android_update,
      storage_marker_exists,
      storage_marker_version,
      mark_storage_initialized,
      sqlite::sqlite_batch,
      #[cfg(desktop)]
      mini_chat::open_mini_chat_window,
      #[cfg(desktop)]
      mini_chat::focus_main_window,
      #[cfg(desktop)]
      updater::check_update_from
    ])
    .setup(|app| {
      // Windows 平台配置与主配置的 windows 数组合并可能恢复原生边框，
      // 在窗口创建后再次强制关闭装饰，确保只保留前端自定义标题栏。
      #[cfg(desktop)]
      if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_decorations(false);
        let _ = window.set_title("CosBox");
        let handle = app.handle().clone();
        window.on_window_event(move |event| {
          if let tauri::WindowEvent::Destroyed = event {
            handle.exit(0);
          }
        });
      }
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      // 自动更新与重启进程仅桌面端可用（Android/iOS 由应用商店渠道更新）。
      #[cfg(desktop)]
      {
        app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
        app.handle().plugin(tauri_plugin_process::init())?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}

/// 把文件写入系统「下载」目录，返回保存位置（content:// URI 或完整路径）。
/// 仅 Android 实现（MediaStore，无需存储权限）；其他平台返回错误（前端只在 Android 调用）。
/// `bytes` 为 base64 编码的二进制内容：TypedArray 经 IPC 会序列化成超长 JSON 数字数组，
/// 大工作区导出会导致 WebView 内存暴涨，因此前端先转成 base64 字符串再传输。
#[tauri::command]
fn save_to_downloads(filename: String, mime: String, bytes: String) -> Result<String, String> {
  #[cfg(target_os = "android")]
  {
    return android_save::save_to_downloads(&filename, &mime, &bytes);
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = (filename, mime, bytes);
    Err("save_to_downloads 仅在 Android 上可用".to_string())
  }
}

/// 把下载好的 APK 写入应用缓存并调起 Android 系统安装器。
#[tauri::command]
fn install_android_update(filename: String, bytes: String) -> Result<String, String> {
  #[cfg(target_os = "android")]
  {
    android_save::install_update(&filename, &bytes)
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = (filename, bytes);
    Err("install_android_update 仅在 Android 上可用".to_string())
  }
}

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

pub const MINI_CHAT_WINDOW_LABEL: &str = "mini-chat";

/// Create the singleton Mini chat window, or restore and focus the existing one.
#[tauri::command]
pub async fn open_mini_chat_window(app: AppHandle) -> Result<(), String> {
  if let Some(window) = app.get_webview_window(MINI_CHAT_WINDOW_LABEL) {
    window.unminimize().map_err(|err| err.to_string())?;
    window.show().map_err(|err| err.to_string())?;
    return window.set_focus().map_err(|err| err.to_string());
  }

  let window = WebviewWindowBuilder::new(
    &app,
    MINI_CHAT_WINDOW_LABEL,
    WebviewUrl::App("index.html".into()),
  )
  .initialization_script("window.__COSBOX_MINI_WINDOW__ = true;")
  .title("CosBox Mini chat")
  .inner_size(440.0, 640.0)
  .min_inner_size(360.0, 420.0)
  .resizable(true)
  .decorations(false)
  .build()
  .map_err(|err| err.to_string())?;
  window.set_focus().map_err(|err| err.to_string())
}

#[tauri::command]
pub fn focus_main_window(app: AppHandle) -> Result<(), String> {
  let window = app
    .get_webview_window("main")
    .ok_or_else(|| "主窗口不存在".to_string())?;
  window.unminimize().map_err(|err| err.to_string())?;
  window.show().map_err(|err| err.to_string())?;
  window.set_focus().map_err(|err| err.to_string())
}

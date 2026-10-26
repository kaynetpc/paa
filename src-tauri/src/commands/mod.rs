mod app;
mod shell;

use tauri::ipc::Invoke;

/// Registers every command the WebView may call.
/// Add a command to this list when its module lands.
pub fn handler() -> impl Fn(Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        app::app_status,
        shell::shell_open_panel,
        shell::shell_hide_panel,
        shell::shell_quit
    ]
}

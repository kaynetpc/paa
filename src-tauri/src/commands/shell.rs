use tauri::AppHandle;

use crate::windows;

#[tauri::command]
pub fn shell_open_panel(app: AppHandle) {
    windows::open_panel(&app);
}

#[tauri::command]
pub fn shell_hide_panel(app: AppHandle) {
    windows::hide_panel(&app);
}

#[tauri::command]
pub fn shell_quit(app: AppHandle) {
    windows::quit(&app);
}

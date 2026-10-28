use tauri::{AppHandle, State};

use crate::error::AppError;
use crate::wake::{WakeHub, WakeStatus};

#[tauri::command]
pub fn wake_status(hub: State<'_, WakeHub>) -> WakeStatus {
    hub.status()
}

#[tauri::command]
pub fn wake_set_enabled(
    app: AppHandle,
    hub: State<'_, WakeHub>,
    enabled: bool,
) -> Result<WakeStatus, AppError> {
    hub.set_enabled(&app, enabled)?;
    Ok(hub.status())
}

#[tauri::command]
pub fn wake_begin(hub: State<'_, WakeHub>) -> bool {
    hub.begin()
}

#[tauri::command]
pub fn wake_suspend(hub: State<'_, WakeHub>) {
    hub.suspend();
}

#[tauri::command]
pub fn wake_resume(app: AppHandle, hub: State<'_, WakeHub>) {
    hub.resume(&app);
}

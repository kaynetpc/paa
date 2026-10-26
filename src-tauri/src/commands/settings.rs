use tauri::State;

use crate::db::{DbGate, Settings, SettingsPatch};
use crate::error::AppError;

#[tauri::command]
pub fn settings_get(gate: State<'_, DbGate>) -> Result<Settings, AppError> {
    gate.wait()?.settings()
}

#[tauri::command]
pub fn settings_update(
    gate: State<'_, DbGate>,
    patch: SettingsPatch,
) -> Result<Settings, AppError> {
    gate.wait()?.update_settings(&patch)
}

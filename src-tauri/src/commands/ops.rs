use serde::Serialize;
use tauri::{AppHandle, State};

use crate::db::{DbGate, StorageInfo};
use crate::error::AppError;
use crate::security;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsInfo {
    pub version: String,
    pub migration_version: i64,
    pub log_directory: String,
    pub recent_errors: Vec<String>,
}

#[tauri::command]
pub fn storage_info(app: AppHandle, gate: State<'_, DbGate>) -> Result<StorageInfo, AppError> {
    let path = crate::db::sqlite_path(&app)?;
    gate.wait()?.storage_info(&path)
}

#[tauri::command]
pub fn diagnostics_info(gate: State<'_, DbGate>) -> Result<DiagnosticsInfo, AppError> {
    let db = gate.wait()?;
    Ok(DiagnosticsInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        migration_version: db.migration_version()?,
        log_directory: security::log_directory()
            .map(|path| path.display().to_string())
            .unwrap_or_default(),
        recent_errors: security::recent_error_codes(8),
    })
}

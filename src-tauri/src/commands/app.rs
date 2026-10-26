use serde::Serialize;
use tauri::{AppHandle, State};

use crate::db::DbGate;
use crate::error::AppError;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppStatus {
    pub version: String,
    pub db_ready: bool,
    pub setup_complete: bool,
}

#[tauri::command]
pub fn app_status(app: AppHandle, gate: State<'_, DbGate>) -> Result<AppStatus, AppError> {
    let (db_ready, setup_complete) = match gate.try_get() {
        Some(db) => (
            true,
            db.settings()
                .map(|settings| settings.setup_complete)
                .unwrap_or(false),
        ),
        None => (false, false),
    };
    Ok(AppStatus {
        version: app.package_info().version.to_string(),
        db_ready,
        setup_complete,
    })
}

use serde::Serialize;
use tauri::AppHandle;

use crate::error::AppError;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppStatus {
    pub version: String,
    pub db_ready: bool,
    pub setup_complete: bool,
}

#[tauri::command]
pub fn app_status(app: AppHandle) -> Result<AppStatus, AppError> {
    Ok(AppStatus {
        version: app.package_info().version.to_string(),
        db_ready: false,
        setup_complete: false,
    })
}

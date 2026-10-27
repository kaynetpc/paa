use tauri::AppHandle;
use tauri::State;
use tauri_plugin_dialog::DialogExt;

use crate::db::{Conversation, DbGate, Project, ProjectPreview};
use crate::error::AppError;

#[tauri::command]
pub fn project_list(gate: State<'_, DbGate>) -> Result<Vec<Project>, AppError> {
    gate.wait()?.list_projects()
}

#[tauri::command]
pub fn project_create(
    gate: State<'_, DbGate>,
    name: String,
    folder: String,
) -> Result<Project, AppError> {
    gate.wait()?.create_project(&name, &folder)
}

#[tauri::command]
pub fn project_delete(gate: State<'_, DbGate>, id: String) -> Result<(), AppError> {
    gate.wait()?.delete_project(&id)
}

#[tauri::command]
pub fn project_preview(gate: State<'_, DbGate>, id: String) -> Result<ProjectPreview, AppError> {
    gate.wait()?.project_preview(&id)
}

#[tauri::command]
pub fn conversation_set_project(
    gate: State<'_, DbGate>,
    id: String,
    project_id: Option<String>,
) -> Result<Conversation, AppError> {
    gate.wait()?
        .set_conversation_project(&id, project_id.as_deref())
}

#[tauri::command]
pub async fn project_choose_folder(app: AppHandle) -> Result<Option<String>, AppError> {
    let picked = app
        .dialog()
        .file()
        .set_title("Choose a project folder")
        .blocking_pick_folder();
    match picked {
        None => Ok(None),
        Some(path) => {
            let path = path.into_path().map_err(|_| AppError::InvalidConfig)?;
            Ok(Some(path.display().to_string()))
        }
    }
}

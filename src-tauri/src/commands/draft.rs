use std::path::PathBuf;

use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

use crate::draft::{Draft, DraftCommit, apply_draft};
use crate::error::AppError;

#[tauri::command]
pub async fn draft_choose_path(app: AppHandle, suggested_name: String) -> Result<Option<String>, AppError> {
    let name = safe_name(&suggested_name);
    let picked = app
        .dialog()
        .file()
        .set_title("Save draft")
        .set_file_name(&name)
        .blocking_save_file();
    match picked {
        None => Ok(None),
        Some(path) => {
            let path = path.into_path().map_err(|_| AppError::InvalidConfig)?;
            Ok(Some(path.display().to_string()))
        }
    }
}

#[tauri::command]
pub fn draft_save(path: String, body: String) -> Result<(), AppError> {
    let draft = Draft {
        kind: "log".to_string(),
        title: String::new(),
        body,
        to: String::new(),
    };
    apply_draft(DraftCommit::Save, &draft, Some(&PathBuf::from(path)))?;
    Ok(())
}

/// Opens the draft in the mail app. PAA does not send the message.
#[tauri::command]
pub fn draft_send(to: String, title: String, body: String) -> Result<(), AppError> {
    let draft = Draft {
        kind: "email".to_string(),
        title,
        body,
        to,
    };
    let url = apply_draft(DraftCommit::Send, &draft, None)?.ok_or(AppError::Unexpected)?;
    opener::open(url).map_err(|_| AppError::Unexpected)?;
    Ok(())
}

fn safe_name(name: &str) -> String {
    let base = name.rsplit(['\\', '/']).next().unwrap_or("draft.md");
    let cleaned: String = base
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | '_' | ' '))
        .take(60)
        .collect();
    let cleaned = cleaned.trim();
    if cleaned.is_empty() {
        "draft.md".to_string()
    } else {
        cleaned.to_string()
    }
}

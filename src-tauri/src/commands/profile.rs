use tauri::State;

use crate::db::{DbGate, Profile, ProfileNote};
use crate::error::AppError;

#[tauri::command]
pub fn profile_get(gate: State<'_, DbGate>) -> Result<Profile, AppError> {
    gate.wait()?.profile()
}

#[tauri::command]
pub fn profile_save(
    gate: State<'_, DbGate>,
    display_name: String,
    email: String,
    about: String,
) -> Result<Profile, AppError> {
    gate.wait()?.save_profile(&display_name, &email, &about)
}

#[tauri::command]
pub fn profile_set_document(
    gate: State<'_, DbGate>,
    kind: String,
    title: String,
    body: String,
) -> Result<Profile, AppError> {
    gate.wait()?.set_document(&kind, &title, &body)
}

#[tauri::command]
pub fn profile_clear_document(gate: State<'_, DbGate>, kind: String) -> Result<Profile, AppError> {
    gate.wait()?.clear_document(&kind)
}

#[tauri::command]
pub fn profile_add_note(
    gate: State<'_, DbGate>,
    body: String,
    source_conversation_id: Option<String>,
) -> Result<ProfileNote, AppError> {
    gate.wait()?
        .add_note(&body, source_conversation_id.as_deref())
}

#[tauri::command]
pub fn profile_extract_url(url: String) -> Result<crate::profile_source::ExtractedText, AppError> {
    crate::profile_source::fetch_public_text(&url)
}

#[tauri::command]
pub fn profile_extract_cv(
    file_name: String,
    data: String,
) -> Result<crate::profile_source::ExtractedText, AppError> {
    let bytes = crate::profile_source::decode_base64(&data)?;
    crate::profile_source::extract_document(&file_name, &bytes)
}

#[tauri::command]
pub fn profile_apply_proposal(
    gate: State<'_, DbGate>,
    display_name: String,
    email: String,
    about: String,
    cv: String,
) -> Result<Profile, AppError> {
    gate.wait()?
        .apply_profile_update(&display_name, &email, &about, &cv)
}

#[tauri::command]
pub fn profile_delete_note(gate: State<'_, DbGate>, id: String) -> Result<(), AppError> {
    gate.wait()?.delete_note(&id)
}

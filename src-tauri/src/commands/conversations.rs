use tauri::State;

use crate::catalog;
use crate::db::{Conversation, DbGate, Message, ModelChange, Page};
use crate::error::AppError;
use crate::keystore::Secrets;

#[tauri::command]
pub fn conversation_create(
    gate: State<'_, DbGate>,
    title: Option<String>,
    use_profile: Option<bool>,
) -> Result<Conversation, AppError> {
    gate.wait()?
        .create_conversation(title.as_deref(), use_profile.unwrap_or(true))
}

#[tauri::command]
pub fn conversation_list(
    gate: State<'_, DbGate>,
    cursor: Option<String>,
    limit: Option<u32>,
) -> Result<Page<Conversation>, AppError> {
    gate.wait()?.list_conversations(cursor.as_deref(), limit)
}

#[tauri::command]
pub fn conversation_get(gate: State<'_, DbGate>, id: String) -> Result<Conversation, AppError> {
    gate.wait()?.get_conversation(&id)
}

#[tauri::command]
pub fn conversation_delete(gate: State<'_, DbGate>, id: String) -> Result<(), AppError> {
    gate.wait()?.delete_conversation(&id)
}

#[tauri::command]
pub fn conversation_rename(
    gate: State<'_, DbGate>,
    id: String,
    title: String,
) -> Result<Conversation, AppError> {
    gate.wait()?.rename_conversation(&id, &title)
}

#[tauri::command]
pub fn conversation_set_use_profile(
    gate: State<'_, DbGate>,
    id: String,
    use_profile: bool,
) -> Result<Conversation, AppError> {
    gate.wait()?.set_use_profile(&id, use_profile)
}

#[tauri::command]
pub fn conversation_touch(gate: State<'_, DbGate>, id: String) -> Result<Conversation, AppError> {
    let db = gate.wait()?;
    db.touch_conversation(&id)?;
    db.get_conversation(&id)
}

#[tauri::command]
pub fn conversation_set_model(
    gate: State<'_, DbGate>,
    id: String,
    model_id: String,
) -> Result<Conversation, AppError> {
    gate.wait()?.set_conversation_model(&id, &model_id)
}

#[tauri::command]
pub fn conversation_set_provider(
    gate: State<'_, DbGate>,
    secrets: State<'_, Secrets>,
    id: String,
    provider_id: String,
    model_id: String,
) -> Result<Conversation, AppError> {
    if catalog::find(&provider_id).is_none()
        || secrets
            .store()
            .get(&catalog::account(&provider_id))?
            .is_none()
    {
        crate::security::record("conversation provider was not changed");
        return Err(AppError::InvalidConfig);
    }
    gate.wait()?
        .set_conversation_provider(&id, &provider_id, &model_id)
}

#[tauri::command]
pub fn model_change_list(
    gate: State<'_, DbGate>,
    conversation_id: String,
) -> Result<Vec<ModelChange>, AppError> {
    gate.wait()?.list_model_changes(&conversation_id)
}

#[tauri::command]
pub fn message_list(
    gate: State<'_, DbGate>,
    conversation_id: String,
    cursor: Option<String>,
    limit: Option<u32>,
) -> Result<Page<Message>, AppError> {
    gate.wait()?
        .list_messages(&conversation_id, cursor.as_deref(), limit)
}

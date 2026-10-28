use base64::Engine;
use tauri::State;

use crate::db::DbGate;
use crate::error::AppError;
use crate::keystore::Secrets;
use crate::providers::{CancelToken, ProviderRegistry};

const MAX_AUDIO_BYTES: usize = 8 * 1024 * 1024;

#[tauri::command]
pub fn speech_transcribe(
    gate: State<'_, DbGate>,
    secrets: State<'_, Secrets>,
    registry: State<'_, ProviderRegistry>,
    conversation_id: String,
    audio_base64: String,
    mime: String,
) -> Result<String, AppError> {
    let audio = base64::engine::general_purpose::STANDARD
        .decode(audio_base64.trim())
        .map_err(|_| AppError::InvalidConfig)?;
    if audio.is_empty() || audio.len() > MAX_AUDIO_BYTES {
        return Err(AppError::InvalidConfig);
    }
    let db = gate.wait()?;
    let conversation = db.get_conversation(&conversation_id)?;
    let provider = registry.get(&conversation.provider_id)?;
    let Some(key) = secrets
        .store()
        .get(&crate::catalog::account(provider.id()))?
    else {
        crate::security::record("speech credential is missing from the credential store");
        return Err(AppError::InvalidKey);
    };
    provider.transcribe(&key, &audio, &mime, &CancelToken::new())
}

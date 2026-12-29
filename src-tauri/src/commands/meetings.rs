use base64::Engine;
use tauri::State;

use crate::db::{DbGate, Meeting};
use crate::error::AppError;
use crate::keystore::Secrets;
use crate::providers::{CancelToken, ChatRequest, ChatTurn, ProviderRegistry, StreamSink};

const MAX_AUDIO_BYTES: usize = 8 * 1024 * 1024;

#[tauri::command]
pub fn meeting_list(gate: State<'_, DbGate>) -> Result<Vec<Meeting>, AppError> {
    gate.wait()?.list_meetings()
}

#[tauri::command]
pub fn meeting_delete(gate: State<'_, DbGate>, id: String) -> Result<(), AppError> {
    gate.wait()?.delete_meeting(&id)
}

#[tauri::command]
pub fn meeting_start(gate: State<'_, DbGate>) -> Result<Meeting, AppError> {
    gate.wait()?.start_meeting()
}

#[tauri::command]
pub fn meeting_append(
    gate: State<'_, DbGate>,
    secrets: State<'_, Secrets>,
    registry: State<'_, ProviderRegistry>,
    id: String,
    audio_base64: String,
    mime: String,
) -> Result<(), AppError> {
    let audio = base64::engine::general_purpose::STANDARD
        .decode(audio_base64.trim())
        .map_err(|_| AppError::InvalidConfig)?;
    if audio.is_empty() || audio.len() > MAX_AUDIO_BYTES {
        return Err(AppError::InvalidConfig);
    }
    let db = gate.wait()?;
    let settings = db.settings()?;
    let provider = registry.get(&settings.active_provider)?;
    let Some(key) = secrets
        .store()
        .get(&crate::catalog::account(provider.id()))?
    else {
        crate::security::record("meeting credential is missing from the credential store");
        return Err(AppError::InvalidKey);
    };
    let transcript = provider.transcribe(&key, &audio, &mime, &CancelToken::new())?;
    db.append_meeting_transcript(&id, &transcript)
}

#[tauri::command]
pub fn meeting_finish_recording(
    gate: State<'_, DbGate>,
    id: String,
) -> Result<Meeting, AppError> {
    gate.wait()?.finish_meeting_recording(&id)
}

/// Transcribes one meeting clip and stores the text. The clip is not written.
#[tauri::command]
pub fn meeting_finish(
    gate: State<'_, DbGate>,
    secrets: State<'_, Secrets>,
    registry: State<'_, ProviderRegistry>,
    audio_base64: String,
    mime: String,
) -> Result<Meeting, AppError> {
    let audio = base64::engine::general_purpose::STANDARD
        .decode(audio_base64.trim())
        .map_err(|_| AppError::InvalidConfig)?;
    if audio.is_empty() || audio.len() > MAX_AUDIO_BYTES {
        return Err(AppError::InvalidConfig);
    }
    let db = gate.wait()?;
    let settings = db.settings()?;
    let provider = registry.get(&settings.active_provider)?;
    let Some(key) = secrets
        .store()
        .get(&crate::catalog::account(provider.id()))?
    else {
        crate::security::record("meeting credential is missing from the credential store");
        return Err(AppError::InvalidKey);
    };
    let transcript = provider.transcribe(&key, &audio, &mime, &CancelToken::new())?;
    db.create_meeting(&transcript)
}

const SUMMARIZE_PROMPT: &str = "\
Summarize this meeting transcript. Produce a concise summary with these sections:
## Key Points
Bullet list of the main topics discussed.
## Decisions
Any decisions that were made.
## Action Items
Tasks or follow-ups assigned, with who is responsible if mentioned.
Keep it short — no more than a few bullets per section. Skip any section that has nothing.";

struct CollectSink(String);

impl StreamSink for CollectSink {
    fn delta(&mut self, text: &str) {
        self.0.push_str(text);
    }
}

#[tauri::command]
pub fn meeting_summarize(
    gate: State<'_, DbGate>,
    secrets: State<'_, Secrets>,
    registry: State<'_, ProviderRegistry>,
    id: String,
) -> Result<Meeting, AppError> {
    let db = gate.wait()?;
    let meeting = db.get_meeting(&id)?;
    if meeting.transcript.trim().is_empty() {
        return Err(AppError::InvalidConfig);
    }
    let settings = db.settings()?;
    let provider = registry.get(&settings.active_provider)?;
    let model = db.provider_default_model(&settings.active_provider)?;
    let Some(key) = secrets
        .store()
        .get(&crate::catalog::account(provider.id()))?
    else {
        crate::security::record("meeting credential is missing from the credential store");
        return Err(AppError::InvalidKey);
    };
    let request = ChatRequest {
        model,
        messages: vec![
            ChatTurn {
                role: "user".to_string(),
                content: SUMMARIZE_PROMPT.to_string(),
            },
            ChatTurn {
                role: "user".to_string(),
                content: format!("Transcript:\n{}", meeting.transcript),
            },
        ],
        image: None,
    };
    let mut sink = CollectSink(String::new());
    provider.stream_chat(&key, &request, &mut sink, &CancelToken::new())?;
    let summary = sink.0.trim().to_string();
    if summary.is_empty() {
        return Err(AppError::Unexpected);
    }
    db.set_meeting_summary(&id, &summary)
}
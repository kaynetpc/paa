use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::chat::{self, ChatContext, ChatEvents, ChatRuns};
use crate::db::DbGate;
use crate::error::AppError;
use crate::keystore::Secrets;
use crate::providers::{ProviderRegistry, Usage};

struct TauriChatEvents {
    app: AppHandle,
}

impl ChatEvents for TauriChatEvents {
    fn start(&self, conversation_id: &str, assistant_message_id: &str) {
        emit(
            &self.app,
            "chat://start",
            ChatStart {
                conversation_id: conversation_id.to_string(),
                assistant_message_id: assistant_message_id.to_string(),
            },
        );
    }

    fn delta(&self, assistant_message_id: &str, text: &str) {
        emit(
            &self.app,
            "chat://delta",
            ChatDelta {
                assistant_message_id: assistant_message_id.to_string(),
                text: text.to_string(),
            },
        );
    }

    fn done(&self, assistant_message_id: &str, usage: &Usage) {
        emit(
            &self.app,
            "chat://done",
            ChatDone {
                assistant_message_id: assistant_message_id.to_string(),
                prompt_tokens: usage.prompt_tokens,
                completion_tokens: usage.completion_tokens,
            },
        );
    }

    fn error(&self, assistant_message_id: &str, error: AppError) {
        emit(
            &self.app,
            "chat://error",
            ChatErrorEvent {
                assistant_message_id: assistant_message_id.to_string(),
                code: error.code().to_string(),
                message: error.to_string(),
            },
        );
    }

    fn cancelled(&self, assistant_message_id: &str, text: &str) {
        emit(
            &self.app,
            "chat://cancelled",
            ChatCancelled {
                assistant_message_id: assistant_message_id.to_string(),
                text: text.to_string(),
            },
        );
    }

    fn profile_proposal(
        &self,
        assistant_message_id: &str,
        proposal: &crate::profile_source::ProfileProposal,
    ) {
        emit(
            &self.app,
            "profile://proposal",
            ProfileProposalEvent {
                assistant_message_id,
                proposal,
            },
        );
    }

    fn draft_ready(&self, assistant_message_id: &str, draft: &crate::draft::Draft) {
        emit(
            &self.app,
            "draft://ready",
            DraftReadyEvent {
                assistant_message_id,
                draft,
            },
        );
    }
}

fn emit<T: Serialize + Clone>(app: &AppHandle, event: &str, payload: T) {
    let _ = app.emit(event, payload);
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChatStart {
    conversation_id: String,
    assistant_message_id: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChatDelta {
    assistant_message_id: String,
    text: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChatDone {
    assistant_message_id: String,
    prompt_tokens: Option<i64>,
    completion_tokens: Option<i64>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChatErrorEvent {
    assistant_message_id: String,
    code: String,
    message: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChatCancelled {
    assistant_message_id: String,
    text: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProfileProposalEvent<'a> {
    assistant_message_id: &'a str,
    #[serde(flatten)]
    proposal: &'a crate::profile_source::ProfileProposal,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DraftReadyEvent<'a> {
    assistant_message_id: &'a str,
    #[serde(flatten)]
    draft: &'a crate::draft::Draft,
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn chat_send(
    app: AppHandle,
    gate: State<'_, DbGate>,
    secrets: State<'_, Secrets>,
    registry: State<'_, ProviderRegistry>,
    runs: State<'_, ChatRuns>,
    conversation_id: String,
    text: String,
    capture_screen: Option<bool>,
    screen_sharing: Option<bool>,
    screen_image: Option<String>,
) -> Result<chat::ChatAccepted, AppError> {
    let db = gate.wait()?;
    let conversation = db.get_conversation(&conversation_id)?;
    let provider = registry.shared(&conversation.provider_id)?;
    let confirmed = capture_screen.unwrap_or(false);
    let sharing = screen_sharing.unwrap_or(false);
    let context = ChatContext {
        db,
        secrets: secrets.shared(),
        provider,
        runs: (*runs).clone(),
        events: Arc::new(TauriChatEvents { app }),
    };
    if sharing {
        let (image, b64_for_storage) = match screen_image {
            Some(ref b64) => {
                let bytes = base64::Engine::decode(
                    &base64::engine::general_purpose::STANDARD,
                    b64.trim(),
                )
                .map_err(|_| AppError::ScreenUnavailable)?;
                (bytes, Some(b64.clone()))
            }
            None => {
                let bytes = crate::screen::capture_once()?;
                let encoded = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, &bytes);
                (bytes, Some(encoded))
            }
        };
        chat::send_with_screen(context, &conversation_id, &text, Some(image), b64_for_storage, true)
    } else if crate::screen::include_capture(crate::screen::wants_screen(&text), confirmed) {
        let bytes = crate::screen::capture_once()?;
        let encoded = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, &bytes);
        chat::send_with_screen(context, &conversation_id, &text, Some(bytes), Some(encoded), false)
    } else {
        chat::send(context, &conversation_id, &text)
    }
}

#[tauri::command]
pub fn chat_cancel(runs: State<'_, ChatRuns>, conversation_id: String) -> Result<(), AppError> {
    chat::cancel(&runs, &conversation_id)
}

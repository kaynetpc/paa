mod claude;
mod gemini;
mod openai;
mod service;
mod speech;
mod vision;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;

use crate::error::AppError;

pub use claude::ClaudeProvider;
pub use gemini::GeminiProvider;
pub use openai::OpenAiProvider;
pub use service::{
    ModelInfo, ProviderStatus, list_models, provider_status, remove_key, save_key, set_model,
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ChatTurn {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChatRequest {
    pub model: String,
    pub messages: Vec<ChatTurn>,
    pub image: Option<Vec<u8>>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Usage {
    pub prompt_tokens: Option<i64>,
    pub completion_tokens: Option<i64>,
}

pub trait StreamSink {
    fn delta(&mut self, text: &str);
}

#[derive(Clone, Debug)]
pub struct CancelToken {
    flag: Arc<AtomicBool>,
}

impl CancelToken {
    pub fn new() -> Self {
        Self {
            flag: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn cancel(&self) {
        self.flag.store(true, Ordering::SeqCst);
    }

    pub fn is_cancelled(&self) -> bool {
        self.flag.load(Ordering::SeqCst)
    }
}

pub trait AiProvider: Send + Sync {
    fn id(&self) -> &'static str;

    fn test_key(&self, key: &str) -> Result<(), AppError>;

    fn list_models(&self, key: &str) -> Result<Vec<ModelInfo>, AppError>;

    fn stream_chat(
        &self,
        key: &str,
        request: &ChatRequest,
        sink: &mut dyn StreamSink,
        cancel: &CancelToken,
    ) -> Result<Usage, AppError>;

    fn can_transcribe(&self) -> bool {
        false
    }

    fn can_see(&self, _model: &str) -> bool {
        true
    }

    fn transcribe(
        &self,
        _key: &str,
        _audio: &[u8],
        _mime: &str,
        _cancel: &CancelToken,
    ) -> Result<String, AppError> {
        Err(AppError::SpeechUnsupported)
    }
}

pub struct ProviderRegistry {
    adapters: Vec<Arc<dyn AiProvider>>,
}

impl ProviderRegistry {
    pub fn new() -> Self {
        Self {
            adapters: vec![
                Arc::new(OpenAiProvider::new()),
                Arc::new(OpenAiProvider::openrouter()),
                Arc::new(OpenAiProvider::groq()),
                Arc::new(GeminiProvider::new()),
                Arc::new(ClaudeProvider::new()),
            ],
        }
    }

    pub fn get(&self, id: &str) -> Result<&dyn AiProvider, AppError> {
        self.adapters
            .iter()
            .find(|provider| provider.id() == id)
            .map(|provider| provider.as_ref())
            .ok_or(AppError::InvalidConfig)
    }

    pub fn shared(&self, id: &str) -> Result<Arc<dyn AiProvider>, AppError> {
        self.adapters
            .iter()
            .find(|provider| provider.id() == id)
            .cloned()
            .ok_or(AppError::InvalidConfig)
    }
}

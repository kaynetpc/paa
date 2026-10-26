mod openai;
mod service;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;

use crate::error::AppError;

pub use openai::OpenAiProvider;
pub use service::{
    ModelInfo, ProviderStatus, list_models, provider_status, remove_key, save_key, set_model,
    test_stored_key,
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
}

pub struct ProviderRegistry {
    openai: Arc<OpenAiProvider>,
}

impl ProviderRegistry {
    pub fn new() -> Self {
        Self {
            openai: Arc::new(OpenAiProvider::new()),
        }
    }

    pub fn get(&self, id: &str) -> Result<&dyn AiProvider, AppError> {
        match id {
            "openai" => Ok(self.openai.as_ref()),
            _ => Err(AppError::InvalidConfig),
        }
    }

    pub fn shared(&self, id: &str) -> Result<Arc<dyn AiProvider>, AppError> {
        match id {
            "openai" => Ok(Arc::clone(&self.openai) as Arc<dyn AiProvider>),
            _ => Err(AppError::InvalidConfig),
        }
    }
}

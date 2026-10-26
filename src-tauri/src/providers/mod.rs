mod openai;
mod service;

use crate::error::AppError;

pub use openai::OpenAiProvider;
pub use service::{
    ModelInfo, ProviderStatus, list_models, provider_status, remove_key, save_key, set_model,
    test_stored_key,
};

pub trait AiProvider: Send + Sync {
    fn id(&self) -> &'static str;

    fn test_key(&self, key: &str) -> Result<(), AppError>;

    fn list_models(&self, key: &str) -> Result<Vec<ModelInfo>, AppError>;
}

pub struct ProviderRegistry {
    openai: OpenAiProvider,
}

impl ProviderRegistry {
    pub fn new() -> Self {
        Self {
            openai: OpenAiProvider::new(),
        }
    }

    pub fn get(&self, id: &str) -> Result<&dyn AiProvider, AppError> {
        match id {
            "openai" => Ok(&self.openai),
            _ => Err(AppError::InvalidConfig),
        }
    }
}

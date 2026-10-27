use serde::Serialize;
use zeroize::Zeroizing;

use crate::catalog;
use crate::db::{Database, SettingsPatch};
use crate::error::AppError;
use crate::keystore::SecretStore;

use super::AiProvider;

const KEY_MIN: usize = 20;
const KEY_MAX: usize = 512;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderStatus {
    pub provider_id: String,
    pub has_key: bool,
    pub hint: Option<String>,
    pub model: Option<String>,
}

pub fn save_key(
    db: &Database,
    secrets: &dyn SecretStore,
    provider: &dyn AiProvider,
    provider_id: &str,
    key: &str,
) -> Result<ProviderStatus, AppError> {
    require_adapter(provider_id, provider)?;
    let key = Zeroizing::new(normalize_key(key)?);
    provider.test_key(&key)?;
    secrets.set(&catalog::account(provider_id), &key)?;
    db.save_provider_hint(provider_id, &hint(&key))?;
    mark_setup(db, true)?;
    status(db, secrets, provider_id)
}

#[cfg(test)]
pub fn test_stored_key(
    db: &Database,
    secrets: &dyn SecretStore,
    provider: &dyn AiProvider,
    provider_id: &str,
) -> Result<(), AppError> {
    require_adapter(provider_id, provider)?;
    let Some(key) = secrets.get(&catalog::account(provider_id))? else {
        crate::security::record(&format!(
            "{provider_id} credential is missing from the credential store"
        ));
        return Err(AppError::InvalidConfig);
    };
    provider.test_key(&key)?;
    mark_setup(db, true)
}

pub fn list_models(
    secrets: &dyn SecretStore,
    provider: &dyn AiProvider,
    provider_id: &str,
) -> Result<Vec<ModelInfo>, AppError> {
    require_adapter(provider_id, provider)?;
    let Some(key) = secrets.get(&catalog::account(provider_id))? else {
        crate::security::record(&format!(
            "{provider_id} credential is missing from the credential store"
        ));
        return Err(AppError::InvalidConfig);
    };
    provider.list_models(&key)
}

pub fn set_model(
    db: &Database,
    secrets: &dyn SecretStore,
    provider_id: &str,
    model_id: &str,
) -> Result<ProviderStatus, AppError> {
    require_provider(provider_id)?;
    let model = model_id.trim();
    if model.is_empty() || model.chars().count() > 128 || model.chars().any(char::is_control) {
        return Err(AppError::InvalidConfig);
    }
    if secrets.get(&catalog::account(provider_id))?.is_none() {
        return Err(AppError::InvalidConfig);
    }
    db.set_provider_model(provider_id, model)?;
    db.update_settings(&SettingsPatch {
        active_provider: Some(provider_id.to_string()),
        setup_complete: Some(true),
        ..SettingsPatch::default()
    })?;
    status(db, secrets, provider_id)
}

pub fn remove_key(
    db: &Database,
    secrets: &dyn SecretStore,
    provider_id: &str,
) -> Result<ProviderStatus, AppError> {
    require_provider(provider_id)?;
    secrets.delete(&catalog::account(provider_id))?;
    db.clear_provider_hint(provider_id)?;
    if db.settings()?.active_provider == provider_id {
        mark_setup(db, false)?;
    }
    status(db, secrets, provider_id)
}

pub fn provider_status(
    db: &Database,
    secrets: &dyn SecretStore,
    provider_id: &str,
) -> Result<ProviderStatus, AppError> {
    require_provider(provider_id)?;
    status(db, secrets, provider_id)
}

fn status(
    db: &Database,
    secrets: &dyn SecretStore,
    provider_id: &str,
) -> Result<ProviderStatus, AppError> {
    let row = db.get_provider(provider_id)?;
    let has_key = secrets.get(&catalog::account(provider_id))?.is_some();
    Ok(ProviderStatus {
        provider_id: provider_id.to_string(),
        has_key,
        hint: row
            .as_ref()
            .and_then(|row| public_hint(row.key_hint.as_deref())),
        model: row.and_then(|row| row.default_model),
    })
}

fn mark_setup(db: &Database, complete: bool) -> Result<(), AppError> {
    db.update_settings(&SettingsPatch {
        setup_complete: Some(complete),
        ..SettingsPatch::default()
    })?;
    Ok(())
}

fn require_provider(provider_id: &str) -> Result<(), AppError> {
    if catalog::find(provider_id).is_some() {
        Ok(())
    } else {
        Err(AppError::InvalidConfig)
    }
}

fn require_adapter(provider_id: &str, provider: &dyn AiProvider) -> Result<(), AppError> {
    require_provider(provider_id)?;
    if provider.id() == provider_id {
        Ok(())
    } else {
        Err(AppError::InvalidConfig)
    }
}

fn normalize_key(key: &str) -> Result<String, AppError> {
    let key = key.trim();
    let length = key.chars().count();
    if !(KEY_MIN..=KEY_MAX).contains(&length) || key.chars().any(char::is_whitespace) {
        return Err(AppError::InvalidConfig);
    }
    Ok(key.to_string())
}

fn hint(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    chars[chars.len() - 4..].iter().collect()
}

fn public_hint(hint: Option<&str>) -> Option<String> {
    let hint = hint?;
    (hint.chars().count() == 4).then(|| hint.to_string())
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::{
        hint, list_models, provider_status, remove_key, save_key, set_model, test_stored_key,
    };
    use crate::db::TempDb;
    use crate::error::AppError;
    use crate::keystore::{MemoryStore, SecretStore};
    use crate::providers::{AiProvider, CancelToken, ChatRequest, ModelInfo, StreamSink, Usage};

    const FIXTURE: &str = "sk-test-fixture-key-9f3a";
    const OTHER: &str = "sk-test-fixture-key-other-key";

    struct FakeProvider {
        id: &'static str,
        accept: Mutex<String>,
    }

    impl AiProvider for FakeProvider {
        fn id(&self) -> &'static str {
            self.id
        }

        fn test_key(&self, key: &str) -> Result<(), AppError> {
            if key == *self.accept.lock().expect("accept") {
                Ok(())
            } else {
                Err(AppError::InvalidKey)
            }
        }

        fn list_models(&self, key: &str) -> Result<Vec<ModelInfo>, AppError> {
            self.test_key(key)?;
            Ok(vec![ModelInfo {
                id: "gpt-4o-mini".to_string(),
                display_name: None,
            }])
        }

        fn stream_chat(
            &self,
            key: &str,
            request: &ChatRequest,
            sink: &mut dyn StreamSink,
            cancel: &CancelToken,
        ) -> Result<Usage, AppError> {
            let _ = (key, request, sink, cancel);
            Err(AppError::Unexpected)
        }
    }

    #[test]
    fn an_invalid_key_is_not_stored() {
        let temp = TempDb::open();
        let secrets = MemoryStore::default();
        let provider = FakeProvider {
            id: "openai",
            accept: Mutex::new(FIXTURE.to_string()),
        };
        let error = save_key(temp.db(), &secrets, &provider, "openai", OTHER).unwrap_err();
        assert_eq!(error, AppError::InvalidKey);
        assert!(
            secrets
                .get(&crate::catalog::account("openai"))
                .unwrap()
                .is_none()
        );
        assert!(temp.db().get_provider("openai").unwrap().is_none());
        assert!(!temp.db().settings().unwrap().setup_complete);
        assert_file_omits_key(&temp, OTHER);
    }

    #[test]
    fn a_valid_key_stores_a_hint_and_lists_models() {
        let temp = TempDb::open();
        let secrets = MemoryStore::default();
        let provider = FakeProvider {
            id: "openai",
            accept: Mutex::new(FIXTURE.to_string()),
        };
        let saved = save_key(temp.db(), &secrets, &provider, "openai", FIXTURE).unwrap();
        let json = serde_json::to_string(&saved).unwrap();
        assert!(!json.contains(FIXTURE));
        assert!(saved.has_key);
        assert_eq!(saved.hint.as_deref(), Some("9f3a"));
        assert!(temp.db().settings().unwrap().setup_complete);
        assert_eq!(
            secrets
                .get(&crate::catalog::account("openai"))
                .unwrap()
                .unwrap()
                .as_str(),
            FIXTURE
        );
        assert_file_omits_key(&temp, FIXTURE);

        let models = list_models(&secrets, &provider, "openai").unwrap();
        assert_eq!(models[0].id, "gpt-4o-mini");
        test_stored_key(temp.db(), &secrets, &provider, "openai").unwrap();

        let selected = set_model(temp.db(), &secrets, "openai", "gpt-4o-mini").unwrap();
        assert_eq!(selected.model.as_deref(), Some("gpt-4o-mini"));
        let created = temp.db().create_conversation(Some("Hello"), true).unwrap();
        assert_eq!(created.provider_id, "openai");
        assert_eq!(created.model, "gpt-4o-mini");

        let cleared = remove_key(temp.db(), &secrets, "openai").unwrap();
        assert!(!cleared.has_key);
        assert_eq!(cleared.hint, None);
        assert!(
            secrets
                .get(&crate::catalog::account("openai"))
                .unwrap()
                .is_none()
        );
        assert!(!temp.db().settings().unwrap().setup_complete);
        let row = temp.db().get_provider("openai").unwrap().unwrap();
        assert_eq!(row.key_hint, None);
    }

    #[test]
    fn a_missing_credential_cannot_be_tested() {
        let temp = TempDb::open();
        let secrets = MemoryStore::default();
        let provider = FakeProvider {
            id: "openai",
            accept: Mutex::new(FIXTURE.to_string()),
        };
        assert_eq!(
            test_stored_key(temp.db(), &secrets, &provider, "openai").unwrap_err(),
            AppError::InvalidConfig
        );
        assert_eq!(
            provider_status(temp.db(), &secrets, "other").unwrap_err(),
            AppError::InvalidConfig
        );
        assert_eq!(hint(FIXTURE), "9f3a");
    }

    #[test]
    fn each_provider_keeps_its_own_key() {
        let temp = TempDb::open();
        let secrets = MemoryStore::default();
        let openai = FakeProvider {
            id: "openai",
            accept: Mutex::new(FIXTURE.to_string()),
        };
        let openrouter = FakeProvider {
            id: "openrouter",
            accept: Mutex::new(OTHER.to_string()),
        };
        save_key(temp.db(), &secrets, &openai, "openai", FIXTURE).unwrap();
        save_key(temp.db(), &secrets, &openrouter, "openrouter", OTHER).unwrap();
        assert_eq!(
            secrets
                .get(&crate::catalog::account("openai"))
                .unwrap()
                .unwrap()
                .as_str(),
            FIXTURE
        );
        assert_eq!(
            secrets
                .get(&crate::catalog::account("openrouter"))
                .unwrap()
                .unwrap()
                .as_str(),
            OTHER
        );
        assert_file_omits_key(&temp, FIXTURE);
        assert_file_omits_key(&temp, OTHER);

        let selected = set_model(temp.db(), &secrets, "openrouter", "openai/gpt-4o").unwrap();
        assert_eq!(selected.model.as_deref(), Some("openai/gpt-4o"));
        let created = temp.db().create_conversation(None, true).unwrap();
        assert_eq!(created.provider_id, "openrouter");
        assert_eq!(created.model, "openai/gpt-4o");

        let cleared = remove_key(temp.db(), &secrets, "openrouter").unwrap();
        assert!(!cleared.has_key);
        assert!(
            secrets
                .get(&crate::catalog::account("openai"))
                .unwrap()
                .is_some()
        );
        assert!(!temp.db().settings().unwrap().setup_complete);
    }

    fn assert_file_omits_key(temp: &TempDb, key: &str) {
        let path = temp.path();
        let directory = path.parent().expect("database directory");
        for entry in std::fs::read_dir(directory).unwrap() {
            let path = entry.unwrap().path();
            if !path.is_file() {
                continue;
            }
            let bytes = std::fs::read(&path).unwrap();
            let text = String::from_utf8_lossy(&bytes);
            assert!(!text.contains(key), "{}", path.display());
        }
    }
}

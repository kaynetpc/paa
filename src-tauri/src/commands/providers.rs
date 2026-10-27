use tauri::State;
use zeroize::Zeroizing;

use crate::catalog;
use crate::db::DbGate;
use crate::error::AppError;
use crate::keystore::Secrets;
use crate::providers::{self, ModelInfo, ProviderRegistry, ProviderStatus};

#[tauri::command]
pub fn provider_catalog() -> Vec<catalog::ProviderChoice> {
    catalog::PROVIDERS.to_vec()
}

#[tauri::command]
pub fn provider_status(
    gate: State<'_, DbGate>,
    secrets: State<'_, Secrets>,
    provider_id: String,
) -> Result<ProviderStatus, AppError> {
    let db = gate.wait()?;
    providers::provider_status(&db, secrets.store(), &provider_id)
}

#[tauri::command]
pub fn provider_save_key(
    gate: State<'_, DbGate>,
    secrets: State<'_, Secrets>,
    registry: State<'_, ProviderRegistry>,
    provider_id: String,
    key: String,
) -> Result<ProviderStatus, AppError> {
    let key = Zeroizing::new(key);
    let db = gate.wait()?;
    let provider = registry.get(&provider_id)?;
    providers::save_key(&db, secrets.store(), provider, &provider_id, &key)
}

#[tauri::command]
pub fn provider_test(
    gate: State<'_, DbGate>,
    secrets: State<'_, Secrets>,
    registry: State<'_, ProviderRegistry>,
    provider_id: String,
) -> Result<(), AppError> {
    let db = gate.wait()?;
    let provider = registry.get(&provider_id)?;
    providers::test_stored_key(&db, secrets.store(), provider, &provider_id)
}

#[tauri::command]
pub fn provider_remove_key(
    gate: State<'_, DbGate>,
    secrets: State<'_, Secrets>,
    provider_id: String,
) -> Result<ProviderStatus, AppError> {
    let db = gate.wait()?;
    providers::remove_key(&db, secrets.store(), &provider_id)
}

#[tauri::command]
pub fn provider_set_model(
    gate: State<'_, DbGate>,
    secrets: State<'_, Secrets>,
    provider_id: String,
    model_id: String,
) -> Result<ProviderStatus, AppError> {
    let db = gate.wait()?;
    providers::set_model(&db, secrets.store(), &provider_id, &model_id)
}

#[tauri::command]
pub fn provider_list_models(
    secrets: State<'_, Secrets>,
    registry: State<'_, ProviderRegistry>,
    provider_id: String,
) -> Result<Vec<ModelInfo>, AppError> {
    let provider = registry.get(&provider_id)?;
    providers::list_models(secrets.store(), provider, &provider_id)
}

mod app;
mod chat;
mod draft;
mod conversations;
mod meetings;
mod ops;
mod profile;
mod projects;
mod providers;
mod settings;
mod shell;
mod speech;
mod wake;

use tauri::ipc::Invoke;

/// Registers every command the WebView may call.
/// Add a command to this list when its module lands.
pub fn handler() -> impl Fn(Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        app::app_status,
        settings::settings_get,
        settings::settings_update,
        providers::provider_catalog,
        providers::provider_status,
        providers::provider_save_key,
        providers::provider_remove_key,
        providers::provider_set_model,
        providers::provider_list_models,
        conversations::conversation_create,
        conversations::conversation_list,
        conversations::conversation_get,
        conversations::conversation_delete,
        conversations::conversation_rename,
        conversations::conversation_set_use_profile,
        conversations::conversation_touch,
        conversations::conversation_set_model,
        conversations::conversation_set_provider,
        projects::conversation_set_project,
        projects::project_list,
        projects::project_create,
        projects::project_delete,
        projects::project_preview,
        projects::project_choose_folder,
        conversations::model_change_list,
        conversations::message_list,
        chat::chat_send,
        chat::chat_cancel,
        meetings::meeting_list,
        meetings::meeting_delete,
        meetings::meeting_start,
        meetings::meeting_append,
        meetings::meeting_finish_recording,
        meetings::meeting_finish,
        meetings::meeting_summarize,
        draft::draft_choose_path,
        draft::draft_save,
        draft::draft_send,
        speech::speech_transcribe,
        wake::wake_status,
        wake::wake_set_enabled,
        wake::wake_begin,
        wake::wake_suspend,
        wake::wake_resume,
        ops::storage_info,
        ops::diagnostics_info,
        profile::profile_get,
        profile::profile_save,
        profile::profile_set_document,
        profile::profile_clear_document,
        profile::profile_add_note,
        profile::profile_delete_note,
        profile::profile_extract_url,
        profile::profile_extract_cv,
        profile::profile_apply_proposal,
        shell::shell_open_panel,
        shell::shell_hide_panel,
        shell::shell_quit,
        shell::shell_open_external
    ]
}

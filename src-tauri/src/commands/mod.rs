mod app;
mod chat;
mod conversations;
mod providers;
mod settings;
mod shell;

use tauri::ipc::Invoke;

/// Registers every command the WebView may call.
/// Add a command to this list when its module lands.
pub fn handler() -> impl Fn(Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        app::app_status,
        settings::settings_get,
        settings::settings_update,
        providers::provider_status,
        providers::provider_save_key,
        providers::provider_test,
        providers::provider_remove_key,
        providers::provider_set_model,
        providers::provider_list_models,
        conversations::conversation_create,
        conversations::conversation_list,
        conversations::conversation_get,
        conversations::conversation_delete,
        conversations::conversation_rename,
        conversations::message_list,
        chat::chat_send,
        chat::chat_cancel,
        shell::shell_open_panel,
        shell::shell_hide_panel,
        shell::shell_quit
    ]
}

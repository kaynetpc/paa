fn main() {
    println!("cargo:rerun-if-changed=permissions/paa.toml");
    let manifest = tauri_build::AppManifest::new()
        .commands(&[
            "app_status",
            "settings_get",
            "settings_update",
            "provider_catalog",
            "provider_status",
            "provider_save_key",
            "provider_remove_key",
            "provider_set_model",
            "provider_list_models",
            "conversation_create",
            "conversation_list",
            "conversation_get",
            "conversation_delete",
            "conversation_set_model",
            "model_change_list",
            "message_list",
            "chat_send",
            "chat_cancel",
            "storage_info",
            "diagnostics_info",
            "shell_open_panel",
            "shell_hide_panel",
            "shell_quit",
            "shell_open_external",
        ])
        .permissions_path_pattern("./permissions/paa.toml");
    if let Err(error) =
        tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
    {
        println!("{error:#}");
        std::process::exit(1);
    }
}

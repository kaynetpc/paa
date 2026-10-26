mod commands;
mod db;
mod error;
mod windows;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            windows::focus_running(app);
        }))
        .plugin(windows::shortcut_plugin())
        .manage(windows::ShellMemory::default())
        .manage(db::DbGate::pending())
        .invoke_handler(commands::handler())
        .setup(|app| {
            windows::start(app.handle())?;
            db::start(app.handle().clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

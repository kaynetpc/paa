use tauri::plugin::TauriPlugin;
use tauri_plugin_global_shortcut::{ShortcutEvent, ShortcutState};

use super::summon;

pub const DEFAULT_SHORTCUT: &str = "Ctrl+Shift+Space";

pub fn plugin() -> TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_shortcut(DEFAULT_SHORTCUT)
        .expect("default shortcut")
        .with_handler(|app, _shortcut, event: ShortcutEvent| {
            if event.state == ShortcutState::Pressed {
                summon(app);
            }
        })
        .build()
}

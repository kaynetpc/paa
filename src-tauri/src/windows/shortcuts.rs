use tauri::AppHandle;
use tauri::plugin::TauriPlugin;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutEvent, ShortcutState};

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

pub fn apply_saved(app: &AppHandle, shortcut: &str) {
    if shortcut.eq_ignore_ascii_case(DEFAULT_SHORTCUT) {
        return;
    }
    let shortcuts = app.global_shortcut();
    if shortcuts.register(shortcut).is_ok() {
        let _ = shortcuts.unregister(DEFAULT_SHORTCUT);
    }
}

#[cfg(test)]
mod tests {
    use super::DEFAULT_SHORTCUT;

    #[test]
    fn stored_default_matches_the_registered_shortcut() {
        assert_eq!(crate::db::Settings::default().shortcut, DEFAULT_SHORTCUT);
    }
}

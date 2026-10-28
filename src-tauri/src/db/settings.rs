use serde::{Deserialize, Serialize};

use crate::error::AppError;

use super::{Database, db_err, now};

const SHORTCUT_DEFAULT: &str = "Ctrl+Shift+Space";

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Appearance {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub setup_complete: bool,
    pub appearance: Appearance,
    pub shortcut: String,
    pub active_provider: String,
    pub bubble_x: Option<f64>,
    pub bubble_y: Option<f64>,
    pub panel_width: Option<f64>,
    pub panel_height: Option<f64>,
    pub theme_colors: String,
    pub new_chat_use_profile: bool,
    pub wake_enabled: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            setup_complete: false,
            appearance: Appearance::System,
            shortcut: SHORTCUT_DEFAULT.to_string(),
            active_provider: "openai".to_string(),
            bubble_x: None,
            bubble_y: None,
            panel_width: None,
            panel_height: None,
            theme_colors: "{}".to_string(),
            new_chat_use_profile: true,
            wake_enabled: false,
        }
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SettingsPatch {
    pub setup_complete: Option<bool>,
    pub appearance: Option<Appearance>,
    pub shortcut: Option<String>,
    pub active_provider: Option<String>,
    pub bubble_x: Option<f64>,
    pub bubble_y: Option<f64>,
    pub panel_width: Option<f64>,
    pub panel_height: Option<f64>,
    pub theme_colors: Option<String>,
    pub new_chat_use_profile: Option<bool>,
    pub wake_enabled: Option<bool>,
}

impl Database {
    pub fn settings(&self) -> Result<Settings, AppError> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare("SELECT key, value FROM settings")
            .map_err(db_err)?;
        let rows = stmt
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(db_err)?;
        let mut settings = Settings::default();
        for row in rows {
            let (key, value) = row.map_err(db_err)?;
            apply_known(&mut settings, &key, &value);
        }
        Ok(settings)
    }

    pub fn update_settings(&self, patch: &SettingsPatch) -> Result<Settings, AppError> {
        if let Some(shortcut) = &patch.shortcut {
            validate_shortcut(shortcut)?;
        }
        if let Some(provider) = &patch.active_provider {
            validate_provider(provider)?;
        }
        if let Some(value) = patch.bubble_x {
            validate_coord(value)?;
        }
        if let Some(value) = patch.bubble_y {
            validate_coord(value)?;
        }
        if let Some(value) = patch.panel_width {
            validate_panel(value)?;
        }
        if let Some(value) = patch.panel_height {
            validate_panel(value)?;
        }
        if let Some(value) = &patch.theme_colors {
            validate_theme_colors(value)?;
        }
        {
            let conn = self.lock()?;
            let tx = conn.unchecked_transaction().map_err(db_err)?;
            if let Some(value) = patch.setup_complete {
                set_key(&tx, "setup_complete", if value { "true" } else { "false" })?;
            }
            if let Some(value) = patch.appearance {
                set_key(&tx, "appearance", appearance_name(value))?;
            }
            if let Some(value) = &patch.shortcut {
                set_key(&tx, "shortcut", value.trim())?;
            }
            if let Some(value) = &patch.active_provider {
                set_key(&tx, "active_provider", value)?;
            }
            if let Some(value) = patch.bubble_x {
                set_key(&tx, "bubble_x", &value.to_string())?;
            }
            if let Some(value) = patch.bubble_y {
                set_key(&tx, "bubble_y", &value.to_string())?;
            }
            if let Some(value) = patch.panel_width {
                set_key(&tx, "panel_width", &value.to_string())?;
            }
            if let Some(value) = patch.panel_height {
                set_key(&tx, "panel_height", &value.to_string())?;
            }
            if let Some(value) = &patch.theme_colors {
                let stored = if value.trim().is_empty() {
                    "{}"
                } else {
                    value.trim()
                };
                set_key(&tx, "theme_colors", stored)?;
            }
            if let Some(value) = patch.new_chat_use_profile {
                set_key(
                    &tx,
                    "new_chat_use_profile",
                    if value { "true" } else { "false" },
                )?;
            }
            if let Some(value) = patch.wake_enabled {
                set_key(&tx, "wake_enabled", if value { "true" } else { "false" })?;
            }
            tx.commit().map_err(db_err)?;
        }
        self.settings()
    }

    pub fn set_bubble_position(&self, x: f64, y: f64) -> Result<(), AppError> {
        validate_coord(x)?;
        validate_coord(y)?;
        let conn = self.lock()?;
        let tx = conn.unchecked_transaction().map_err(db_err)?;
        set_key(&tx, "bubble_x", &x.to_string())?;
        set_key(&tx, "bubble_y", &y.to_string())?;
        tx.commit().map_err(db_err)?;
        Ok(())
    }

    pub fn set_panel_size(&self, width: f64, height: f64) -> Result<(), AppError> {
        validate_panel(width)?;
        validate_panel(height)?;
        let conn = self.lock()?;
        let tx = conn.unchecked_transaction().map_err(db_err)?;
        set_key(&tx, "panel_width", &width.to_string())?;
        set_key(&tx, "panel_height", &height.to_string())?;
        tx.commit().map_err(db_err)?;
        Ok(())
    }

    #[cfg(test)]
    pub(crate) fn set_raw(&self, key: &str, value: &str) -> Result<(), AppError> {
        let conn = self.lock()?;
        set_key(&conn, key, value)
    }
}

fn apply_known(settings: &mut Settings, key: &str, value: &str) {
    match key {
        "setup_complete" => {
            if let Some(value) = parse_bool(value) {
                settings.setup_complete = value;
            }
        }
        "appearance" => {
            if let Some(value) = parse_appearance(value) {
                settings.appearance = value;
            }
        }
        "shortcut" => {
            if !value.trim().is_empty() {
                settings.shortcut = value.to_string();
            }
        }
        "active_provider" => {
            if crate::catalog::find(value).is_some() {
                settings.active_provider = value.to_string();
            }
        }
        "bubble_x" => settings.bubble_x = parse_coord(value),
        "bubble_y" => settings.bubble_y = parse_coord(value),
        "panel_width" => settings.panel_width = parse_panel(value),
        "panel_height" => settings.panel_height = parse_panel(value),
        "theme_colors" if validate_theme_colors(value).is_ok() => {
            settings.theme_colors = value.to_string();
        }
        "new_chat_use_profile" => {
            if let Some(value) = parse_bool(value) {
                settings.new_chat_use_profile = value;
            }
        }
        "wake_enabled" => {
            if let Some(value) = parse_bool(value) {
                settings.wake_enabled = value;
            }
        }
        _ => {}
    }
}

fn set_key(conn: &rusqlite::Connection, key: &str, value: &str) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        rusqlite::params![key, value, now()],
    )
    .map_err(db_err)?;
    Ok(())
}

fn parse_bool(value: &str) -> Option<bool> {
    match value {
        "true" => Some(true),
        "false" => Some(false),
        _ => None,
    }
}

fn parse_appearance(value: &str) -> Option<Appearance> {
    match value {
        "system" => Some(Appearance::System),
        "light" => Some(Appearance::Light),
        "dark" => Some(Appearance::Dark),
        _ => None,
    }
}

fn appearance_name(value: Appearance) -> &'static str {
    match value {
        Appearance::System => "system",
        Appearance::Light => "light",
        Appearance::Dark => "dark",
    }
}

fn parse_coord(value: &str) -> Option<f64> {
    let value: f64 = value.parse().ok()?;
    value.is_finite().then_some(value)
}

fn parse_panel(value: &str) -> Option<f64> {
    let value = parse_coord(value)?;
    (200.0..=4000.0).contains(&value).then_some(value)
}

fn validate_coord(value: f64) -> Result<(), AppError> {
    if value.is_finite() {
        Ok(())
    } else {
        Err(AppError::InvalidConfig)
    }
}

fn validate_panel(value: f64) -> Result<(), AppError> {
    if parse_panel(&value.to_string()).is_some() {
        Ok(())
    } else {
        Err(AppError::InvalidConfig)
    }
}

fn validate_provider(value: &str) -> Result<(), AppError> {
    if crate::catalog::find(value).is_some() {
        Ok(())
    } else {
        Err(AppError::InvalidConfig)
    }
}

const THEME_COLOR_KEYS: &[&str] = &[
    "background",
    "surface",
    "surfaceSecondary",
    "text",
    "textSecondary",
    "border",
    "primary",
    "primaryHover",
    "primaryPressed",
    "primaryText",
    "focusRing",
    "success",
    "warning",
    "danger",
];

fn validate_theme_colors(value: &str) -> Result<(), AppError> {
    let value = value.trim();
    if value.is_empty() {
        return Ok(());
    }
    if value.len() > 4096 {
        return Err(AppError::InvalidConfig);
    }
    let parsed: serde_json::Value =
        serde_json::from_str(value).map_err(|_| AppError::InvalidConfig)?;
    let Some(object) = parsed.as_object() else {
        return Err(AppError::InvalidConfig);
    };
    for (key, entry) in object {
        if key == "id" {
            let Some(id) = entry.as_str() else {
                return Err(AppError::InvalidConfig);
            };
            if id.is_empty()
                || id.len() > 32
                || !id
                    .chars()
                    .all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-')
            {
                return Err(AppError::InvalidConfig);
            }
            continue;
        }
        if key != "light" && key != "dark" {
            return Err(AppError::InvalidConfig);
        }
        let Some(colors) = entry.as_object() else {
            return Err(AppError::InvalidConfig);
        };
        for (name, color) in colors {
            if !THEME_COLOR_KEYS.contains(&name.as_str()) {
                return Err(AppError::InvalidConfig);
            }
            let Some(hex) = color.as_str() else {
                return Err(AppError::InvalidConfig);
            };
            if !is_hex_color(hex) {
                return Err(AppError::InvalidConfig);
            }
        }
    }
    Ok(())
}

fn is_hex_color(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(|byte| byte.is_ascii_hexdigit())
}

fn validate_shortcut(value: &str) -> Result<(), AppError> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > 64 {
        Err(AppError::InvalidConfig)
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::{Appearance, SettingsPatch};
    use crate::db::TempDb;

    #[test]
    fn unknown_keys_are_ignored_and_known_values_round_trip() {
        let mut temp = TempDb::open();
        temp.db().set_raw("future_flag", "1").unwrap();
        temp.db().set_raw("appearance", "neon").unwrap();
        let settings = temp.db().settings().unwrap();
        assert!(!settings.setup_complete);
        assert_eq!(settings.appearance, Appearance::System);

        let updated = temp
            .db()
            .update_settings(&SettingsPatch {
                setup_complete: Some(true),
                appearance: Some(Appearance::Dark),
                shortcut: Some("Ctrl+Alt+P".to_string()),
                bubble_x: Some(12.5),
                bubble_y: Some(40.0),
                panel_width: Some(400.0),
                panel_height: Some(600.0),
                ..SettingsPatch::default()
            })
            .unwrap();
        assert!(updated.setup_complete);
        assert_eq!(updated.appearance, Appearance::Dark);
        assert_eq!(updated.shortcut, "Ctrl+Alt+P");
        assert_eq!(updated.bubble_x, Some(12.5));
        assert_eq!(updated.panel_height, Some(600.0));

        temp.reopen();
        assert_eq!(temp.db().settings().unwrap(), updated);
    }

    #[test]
    fn invalid_settings_are_rejected() {
        let temp = TempDb::open();
        let error = temp
            .db()
            .update_settings(&SettingsPatch {
                shortcut: Some("   ".to_string()),
                ..SettingsPatch::default()
            })
            .unwrap_err();
        assert_eq!(error, crate::error::AppError::InvalidConfig);
        let error = temp.db().set_panel_size(10.0, 560.0).unwrap_err();
        assert_eq!(error, crate::error::AppError::InvalidConfig);
    }

    #[test]
    fn theme_colors_round_trip_and_reject_bad_values() {
        let temp = TempDb::open();
        let updated = temp
            .db()
            .update_settings(&SettingsPatch {
                theme_colors: Some(
                    r##"{"id":"paa","light":{"background":"#112233"}}"##.to_string(),
                ),
                ..SettingsPatch::default()
            })
            .unwrap();
        assert_eq!(
            updated.theme_colors,
            r##"{"id":"paa","light":{"background":"#112233"}}"##
        );

        let reset = temp
            .db()
            .update_settings(&SettingsPatch {
                theme_colors: Some(String::new()),
                ..SettingsPatch::default()
            })
            .unwrap();
        assert_eq!(reset.theme_colors, "{}");

        let error = temp
            .db()
            .update_settings(&SettingsPatch {
                theme_colors: Some(r#"{"light":{"background":"red"}}"#.to_string()),
                ..SettingsPatch::default()
            })
            .unwrap_err();
        assert_eq!(error, crate::error::AppError::InvalidConfig);
    }

    #[test]
    fn new_chats_use_the_profile_until_that_choice_is_saved() {
        let mut temp = TempDb::open();
        assert!(temp.db().settings().unwrap().new_chat_use_profile);
        let updated = temp
            .db()
            .update_settings(&SettingsPatch {
                new_chat_use_profile: Some(false),
                ..SettingsPatch::default()
            })
            .unwrap();
        assert!(!updated.new_chat_use_profile);
        temp.reopen();
        assert!(!temp.db().settings().unwrap().new_chat_use_profile);
    }

    #[test]
    fn wake_listening_stays_off_until_it_is_turned_on() {
        let mut temp = TempDb::open();
        assert!(!temp.db().settings().unwrap().wake_enabled);
        let updated = temp
            .db()
            .update_settings(&SettingsPatch {
                wake_enabled: Some(true),
                ..SettingsPatch::default()
            })
            .unwrap();
        assert!(updated.wake_enabled);
        temp.reopen();
        assert!(temp.db().settings().unwrap().wake_enabled);
    }
}

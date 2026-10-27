use tauri::AppHandle;

use crate::error::AppError;
use crate::windows;

#[tauri::command]
pub fn shell_open_panel(app: AppHandle) {
    windows::open_panel(&app);
}

#[tauri::command]
pub fn shell_hide_panel(app: AppHandle) {
    windows::hide_panel(&app);
}

#[tauri::command]
pub fn shell_quit(app: AppHandle) {
    windows::quit(&app);
}

/// Opens an http(s) URL in the system browser. Other schemes are rejected.
#[tauri::command]
pub fn shell_open_external(url: String) -> Result<(), AppError> {
    if !is_public_http(&url) {
        return Err(AppError::InvalidConfig);
    }
    opener::open(&url).map_err(|_| AppError::Unexpected)?;
    Ok(())
}

fn is_public_http(url: &str) -> bool {
    if url.chars().any(|ch| ch.is_whitespace() || ch.is_control()) {
        return false;
    }
    let Ok(parsed) = url::Url::parse(url) else {
        return false;
    };
    matches!(parsed.scheme(), "http" | "https") && parsed.host_str().is_some()
}

#[cfg(test)]
mod tests {
    use super::is_public_http;

    #[test]
    fn only_http_urls_open() {
        assert!(is_public_http("https://example.com/docs"));
        assert!(is_public_http("http://example.com"));
        assert!(!is_public_http("javascript:alert(1)"));
        assert!(!is_public_http("data:text/html,hi"));
        assert!(!is_public_http("file:///C:/Windows/win.ini"));
        assert!(!is_public_http("https://example.com/a b"));
    }
}

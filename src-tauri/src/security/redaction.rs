use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

static LOG_FILE: Mutex<Option<PathBuf>> = Mutex::new(None);

pub fn set_log_file(path: PathBuf) {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(mut slot) = LOG_FILE.lock() {
        *slot = Some(path);
    }
}

pub fn log_directory() -> Option<PathBuf> {
    let slot = LOG_FILE.lock().ok()?;
    Some(slot.as_ref()?.parent()?.to_path_buf())
}

pub fn recent_error_codes(limit: usize) -> Vec<String> {
    let Some(path) = LOG_FILE.lock().ok().and_then(|slot| slot.clone()) else {
        return Vec::new();
    };
    error_codes_in(&path, limit)
}

fn error_codes_in(path: &Path, limit: usize) -> Vec<String> {
    let Ok(text) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    let mut codes = Vec::new();
    for line in text.lines() {
        let Some(code) = line.strip_prefix("error ") else {
            continue;
        };
        let code = code.trim();
        if crate::error::AppError::known_code(code) {
            codes.push(code.to_string());
        }
    }
    if limit == 0 || codes.len() <= limit {
        codes
    } else {
        codes.split_off(codes.len() - limit)
    }
}

/// Strips key-shaped tokens and authorization headers before a line is logged.
pub fn redact(input: &str) -> String {
    let mut output = String::with_capacity(input.len());
    let mut rest = input;
    while !rest.is_empty() {
        if let Some(length) = secret_span(rest) {
            output.push_str("[redacted]");
            rest = &rest[length..];
            continue;
        }
        let next = rest.chars().next().expect("rest is not empty");
        output.push(next);
        rest = &rest[next.len_utf8()..];
    }
    output
}

pub fn record(message: &str) {
    let line = redact(message);
    eprintln!("{line}");
    let Ok(slot) = LOG_FILE.lock() else {
        return;
    };
    let Some(path) = slot.as_ref() else {
        return;
    };
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{line}");
    }
}

fn secret_span(text: &str) -> Option<usize> {
    if let Some(length) = authorization_span(text) {
        return Some(length);
    }
    if let Some(length) = prefixed_token(text, "bearer ") {
        return Some(length);
    }
    if let Some(length) = prefixed_token(text, "sk-") {
        return Some(length);
    }
    if let Some(length) = prefixed_token(text, "gsk_") {
        return Some(length);
    }
    prefixed_token(text, "AIza")
}

fn authorization_span(text: &str) -> Option<usize> {
    const HEADER: &str = "authorization";
    if !starts_with_ignore_ascii(text, HEADER) {
        return None;
    }
    let after = text.get(HEADER.len()..)?;
    let after = after.strip_prefix(':')?;
    let trimmed = after.trim_start();
    let skipped = after.len() - trimmed.len();
    let value = trimmed
        .strip_prefix("bearer ")
        .or_else(|| trimmed.strip_prefix("Bearer "))
        .unwrap_or(trimmed);
    let bearer_len = trimmed.len() - value.len();
    let token = token_len(value)?;
    Some(HEADER.len() + 1 + skipped + bearer_len + token)
}

fn prefixed_token(text: &str, prefix: &str) -> Option<usize> {
    if !starts_with_ignore_ascii(text, prefix) {
        return None;
    }
    let token = token_len(text.get(prefix.len()..)?)?;
    if prefix.eq_ignore_ascii_case("sk-") && token < 8 {
        return None;
    }
    if prefix.eq_ignore_ascii_case("gsk_") && token < 8 {
        return None;
    }
    if prefix.eq_ignore_ascii_case("AIza") && token < 8 {
        return None;
    }
    Some(prefix.len() + token)
}

fn token_len(text: &str) -> Option<usize> {
    let length = text
        .char_indices()
        .take_while(|(_, ch)| is_token_char(*ch))
        .map(|(index, ch)| index + ch.len_utf8())
        .last()?;
    (length >= 4).then_some(length)
}

fn is_token_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '-' || ch == '_'
}

fn starts_with_ignore_ascii(text: &str, prefix: &str) -> bool {
    let Some(head) = text.get(..prefix.len()) else {
        return false;
    };
    head.eq_ignore_ascii_case(prefix)
}

#[cfg(test)]
mod tests {
    use super::{recent_error_codes, record, redact, set_log_file};

    const FIXTURE: &str = "sk-test-fixture-key-9f3a";

    #[test]
    fn redaction_strips_keys_and_authorization_headers() {
        let line = format!(
            "failed for {FIXTURE} and Authorization: Bearer {FIXTURE} gsk_testfixturekey1234 AIzaTestFixtureKey123456"
        );
        let clean = redact(&line);
        assert!(!clean.contains(FIXTURE));
        assert!(!clean.to_ascii_lowercase().contains("bearer sk-"));
        assert!(clean.contains("[redacted]"));
        assert!(!clean.contains("gsk_testfixturekey1234"));
        assert!(!clean.contains("AIzaTestFixtureKey123456"));
    }

    #[test]
    fn a_failed_request_log_omits_the_key_and_authorization() {
        let dir = std::env::temp_dir().join(format!("paa-log-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("paa.log");
        set_log_file(path.clone());
        record(&format!("provider rejected {FIXTURE}"));
        record(&format!("Authorization: Bearer {FIXTURE}"));
        record("error RATE_LIMIT");
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(!text.contains(FIXTURE));
        assert!(!text.to_ascii_lowercase().contains("bearer sk-"));
        assert!(text.contains("[redacted]"));
        assert!(text.contains("error RATE_LIMIT"));
        assert!(
            recent_error_codes(50)
                .iter()
                .any(|code| code == "RATE_LIMIT")
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}

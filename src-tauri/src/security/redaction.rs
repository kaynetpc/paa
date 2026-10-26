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
    eprintln!("{}", redact(message));
}

fn secret_span(text: &str) -> Option<usize> {
    if let Some(length) = authorization_span(text) {
        return Some(length);
    }
    if let Some(length) = prefixed_token(text, "bearer ") {
        return Some(length);
    }
    prefixed_token(text, "sk-")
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
    use super::redact;

    const FIXTURE: &str = "sk-test-fixture-key-9f3a";

    #[test]
    fn redaction_strips_keys_and_authorization_headers() {
        let line = format!("failed for {FIXTURE} and Authorization: Bearer {FIXTURE}");
        let clean = redact(&line);
        assert!(!clean.contains(FIXTURE));
        assert!(!clean.to_ascii_lowercase().contains("bearer sk-"));
        assert!(clean.contains("[redacted]"));
    }
}

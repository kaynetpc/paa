use serde_json::{Value, json};

pub(crate) fn attach_openai(body: &mut Value, png: &[u8]) {
    attach_user_content(body, "messages", png, |text, data| {
        json!([
            {"type": "text", "text": text},
            {"type": "image_url", "image_url": {"url": format!("data:image/png;base64,{data}")}}
        ])
    });
}

pub(crate) fn attach_claude(body: &mut Value, png: &[u8]) {
    attach_user_content(body, "messages", png, |text, data| {
        json!([
            {
                "type": "image",
                "source": {"type": "base64", "media_type": "image/png", "data": data}
            },
            {"type": "text", "text": text}
        ])
    });
}

pub(crate) fn attach_gemini(body: &mut Value, png: &[u8]) {
    let Some(contents) = body.get_mut("contents").and_then(|value| value.as_array_mut()) else {
        return;
    };
    let Some(turn) = contents.iter_mut().rev().find(|turn| {
        turn.get("role").and_then(|role| role.as_str()) == Some("user")
    }) else {
        return;
    };
    let Some(parts) = turn.get_mut("parts").and_then(|value| value.as_array_mut()) else {
        return;
    };
    let data = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, png);
    parts.push(json!({
        "inlineData": {"mimeType": "image/png", "data": data}
    }));
}

fn attach_user_content(body: &mut Value, key: &str, png: &[u8], content: impl Fn(String, String) -> Value) {
    let Some(messages) = body.get_mut(key).and_then(|value| value.as_array_mut()) else {
        return;
    };
    let Some(message) = messages.iter_mut().rev().find(|message| {
        message.get("role").and_then(|role| role.as_str()) == Some("user")
    }) else {
        return;
    };
    let text = message
        .get("content")
        .and_then(|value| value.as_str())
        .unwrap_or("")
        .to_string();
    let data = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, png);
    message["content"] = content(text, data);
}

pub(crate) fn patch(bytes: Vec<u8>, png: Option<&[u8]>, attach: fn(&mut Value, &[u8])) -> Result<Vec<u8>, crate::error::AppError> {
    let Some(png) = png.filter(|bytes| !bytes.is_empty()) else {
        return Ok(bytes);
    };
    let mut value: Value = serde_json::from_slice(&bytes).map_err(|_| crate::error::AppError::Unexpected)?;
    attach(&mut value, png);
    serde_json::to_vec(&value).map_err(|_| crate::error::AppError::Unexpected)
}

#[cfg(test)]
mod tests {
    use super::{attach_claude, attach_openai};
    use serde_json::json;

    #[test]
    fn one_image_is_attached_and_a_later_body_does_not_keep_it() {
        let marker = b"SCREEN-ONCE";
        let encoded = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, marker);
        let mut first = json!({"messages":[{"role":"user","content":"What is on my screen?"}]});
        attach_openai(&mut first, marker);
        let text = first.to_string();
        assert!(text.contains(&encoded));
        assert!(text.contains("image_url"));
        let second = json!({"messages":[{"role":"user","content":"And now?"}]});
        assert!(!second.to_string().contains(&encoded));
        let mut claude = json!({"messages":[{"role":"user","content":"What is on my screen?"}]});
        attach_claude(&mut claude, marker);
        assert!(claude.to_string().contains("media_type"));
        assert!(claude.to_string().contains(&encoded));
    }
}

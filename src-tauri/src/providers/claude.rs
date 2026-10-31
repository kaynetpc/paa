use std::time::Duration;

use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderValue};
use serde::Deserialize;
use serde::Serialize;
use url::Url;

use crate::error::AppError;

use super::{AiProvider, CancelToken, ChatRequest, ChatTurn, ModelInfo, StreamSink, Usage};

const ANTHROPIC_ROOT: &str = "https://api.anthropic.com";
const ANTHROPIC_VERSION: &str = "2023-06-01";
const MAX_TOKENS: u32 = 4096;
const PAGE_LIMIT: usize = 5;
const IDLE_TIMEOUT: Duration = Duration::from_secs(60);

pub struct ClaudeProvider {
    root: String,
    agent: ureq::Agent,
}

impl ClaudeProvider {
    pub fn new() -> Self {
        Self::build(ANTHROPIC_ROOT, Duration::from_secs(20))
    }

    fn build(root: &str, timeout: Duration) -> Self {
        assert!(
            allowed_root(root, cfg!(test)),
            "refusing a Claude host other than api.anthropic.com"
        );
        let agent = ureq::AgentBuilder::new().timeout(timeout).build();
        Self {
            root: root.trim_end_matches('/').to_string(),
            agent,
        }
    }

    #[cfg(test)]
    pub(crate) fn with_base(base: &str) -> Self {
        Self::build(base, Duration::from_secs(5))
    }

    fn list_models_once(&self, key: &str) -> Result<Vec<ModelInfo>, AppError> {
        let mut models = Vec::new();
        let mut after: Option<String> = None;
        for _ in 0..PAGE_LIMIT {
            let url = models_url(&self.root, after.as_deref())?;
            let response = self
                .agent
                .get(url.as_str())
                .set("x-api-key", key)
                .set("anthropic-version", ANTHROPIC_VERSION);
            match response.call() {
                Ok(response) => {
                    let body = response
                        .into_string()
                        .map_err(|_| AppError::ProviderUnavailable)?;
                    let page = parse_model_page(&body)?;
                    models.extend(page.models);
                    if !page.has_more {
                        break;
                    }
                    after = page.last_id;
                    if after.is_none() {
                        break;
                    }
                }
                Err(ureq::Error::Status(status, response)) => {
                    let request_id = header_token(response.header("request-id"));
                    let body = response.into_string().unwrap_or_default();
                    return Err(map_failure(status, &body, &request_id));
                }
                Err(ureq::Error::Transport(_)) => return Err(AppError::Network),
            }
        }
        if models.is_empty() {
            crate::security::record("anthropic model list was empty");
            return Err(AppError::ProviderUnavailable);
        }
        models.sort_by(|left, right| left.id.cmp(&right.id));
        models.dedup_by(|left, right| left.id == right.id);
        Ok(models)
    }
}

impl AiProvider for ClaudeProvider {
    fn id(&self) -> &'static str {
        "anthropic"
    }

    fn test_key(&self, key: &str) -> Result<(), AppError> {
        note_prefix(key);
        match self.list_models_once(key) {
            Ok(_) => Ok(()),
            Err(AppError::Network) => self.list_models_once(key).map(|_| ()),
            Err(error) => Err(error),
        }
    }

    fn list_models(&self, key: &str) -> Result<Vec<ModelInfo>, AppError> {
        note_prefix(key);
        match self.list_models_once(key) {
            Err(AppError::Network) => self.list_models_once(key),
            other => other,
        }
    }

    fn stream_chat(
        &self,
        key: &str,
        request: &ChatRequest,
        sink: &mut dyn StreamSink,
        cancel: &CancelToken,
    ) -> Result<Usage, AppError> {
        if cancel.is_cancelled() {
            return Err(AppError::Cancelled);
        }
        let model = safe_model(&request.model)?;
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_io()
            .enable_time()
            .build()
            .map_err(|_| AppError::Unexpected)?;
        runtime.block_on(read_stream(&self.root, &model, key, request, sink, cancel))
    }
}

fn allowed_root(root: &str, local_ok: bool) -> bool {
    let Ok(url) = Url::parse(root) else {
        return false;
    };
    let Some(host) = url.host_str() else {
        return false;
    };
    if url.scheme() == "https" && host == "api.anthropic.com" {
        return true;
    }
    local_ok && url.scheme() == "http" && host == "127.0.0.1"
}

fn models_url(root: &str, after_id: Option<&str>) -> Result<Url, AppError> {
    let mut url = Url::parse(&format!("{root}/v1/models")).map_err(|_| AppError::Unexpected)?;
    {
        let mut pairs = url.query_pairs_mut();
        pairs.append_pair("limit", "100");
        if let Some(after_id) = after_id {
            pairs.append_pair("after_id", after_id);
        }
    }
    Ok(url)
}

fn note_prefix(key: &str) {
    if !key.starts_with("sk-ant") {
        crate::security::record("anthropic key prefix was not recognized");
    }
}

async fn read_stream(
    root: &str,
    model: &str,
    key: &str,
    request: &ChatRequest,
    sink: &mut dyn StreamSink,
    cancel: &CancelToken,
) -> Result<Usage, AppError> {
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| AppError::Unexpected)?;
    let url = format!("{root}/v1/messages");
    let payload = serde_json::to_vec(&outbound_body(model, request)?)
        .map_err(|_| AppError::Unexpected)?;
    let payload = super::vision::patch(payload, request.image.as_deref(), super::vision::attach_claude)?;
    let mut headers = HeaderMap::new();
    let mut api_key = HeaderValue::from_str(key).map_err(|_| AppError::InvalidConfig)?;
    api_key.set_sensitive(true);
    headers.insert("x-api-key", api_key);
    headers.insert(
        "anthropic-version",
        HeaderValue::from_static(ANTHROPIC_VERSION),
    );
    headers.insert("content-type", HeaderValue::from_static("application/json"));
    let pending = client.post(&url).headers(headers).body(payload).send();
    let response = pending.await.map_err(|_| {
        crate::security::record("anthropic stream failed");
        AppError::Network
    })?;
    let status = response.status();
    let request_id = header_token(
        response
            .headers()
            .get("request-id")
            .and_then(|value| value.to_str().ok()),
    );
    if !status.is_success() {
        let bytes = response.bytes().await.unwrap_or_default();
        let text = String::from_utf8_lossy(&bytes);
        return Err(map_failure(status.as_u16(), &text, &request_id));
    }
    let mut stream = response.bytes_stream();
    let mut buffer = Vec::new();
    let mut usage = Usage::default();
    let mut stop_reason = String::new();
    loop {
        tokio::select! {
            biased;
            () = cancel_signal(cancel) => return Err(AppError::Cancelled),
            next = tokio::time::timeout(IDLE_TIMEOUT, stream.next()) => {
                match next {
                    Err(_) => {
                        crate::security::record("anthropic stream idle");
                        return Err(AppError::Network);
                    }
                    Ok(None) => break,
                    Ok(Some(Err(_))) => {
                        crate::security::record("anthropic stream failed");
                        return Err(AppError::Network);
                    }
                    Ok(Some(Ok(chunk))) => {
                        buffer.extend_from_slice(&chunk);
                        if consume_buffer(&mut buffer, sink, cancel, &mut usage, &mut stop_reason)? {
                            note_stop(sink, &stop_reason);
                            return Ok(usage);
                        }
                    }
                }
            }
        }
    }
    if cancel.is_cancelled() {
        return Err(AppError::Cancelled);
    }
    note_stop(sink, &stop_reason);
    Ok(usage)
}

fn note_stop(sink: &mut dyn StreamSink, stop_reason: &str) {
    match stop_reason {
        "max_tokens" => sink.delta("\n\nReached the length limit."),
        "refusal" => sink.delta("\n\nThe model declined this request."),
        "" | "end_turn" | "stop_sequence" => {}
        other => crate::security::record(&format!("anthropic stop reason {other}")),
    }
}

fn outbound_body<'a>(model: &'a str, request: &'a ChatRequest) -> Result<Outbound<'a>, AppError> {
    let (system, messages) = shape_messages(&request.messages)?;
    Ok(Outbound {
        model,
        max_tokens: MAX_TOKENS,
        system,
        messages,
        stream: true,
    })
}

#[derive(Serialize)]
struct Outbound<'a> {
    model: &'a str,
    max_tokens: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    system: Option<String>,
    messages: Vec<ShapedMessage>,
    stream: bool,
}

#[derive(Serialize)]
struct ShapedMessage {
    role: &'static str,
    content: String,
}

fn shape_messages(turns: &[ChatTurn]) -> Result<(Option<String>, Vec<ShapedMessage>), AppError> {
    let mut system = String::new();
    let mut messages: Vec<ShapedMessage> = Vec::new();
    for turn in turns {
        let text = turn.content.trim();
        if text.is_empty() {
            continue;
        }
        if turn.role == "system" {
            if !system.is_empty() {
                system.push_str("\n\n");
            }
            system.push_str(text);
            continue;
        }
        let role = if turn.role == "assistant" {
            "assistant"
        } else {
            "user"
        };
        if let Some(last) = messages.last_mut()
            && last.role == role
        {
            last.content.push_str("\n\n");
            last.content.push_str(text);
            continue;
        }
        messages.push(ShapedMessage {
            role,
            content: text.to_string(),
        });
    }
    while messages
        .first()
        .is_some_and(|message| message.role == "assistant")
    {
        messages.remove(0);
    }
    if messages.is_empty() {
        return Err(AppError::InvalidConfig);
    }
    let system = if system.is_empty() {
        None
    } else {
        Some(system)
    };
    Ok((system, messages))
}

fn consume_buffer(
    buffer: &mut Vec<u8>,
    sink: &mut dyn StreamSink,
    cancel: &CancelToken,
    usage: &mut Usage,
    stop_reason: &mut String,
) -> Result<bool, AppError> {
    let events = take_events(buffer);
    for event in events {
        if cancel.is_cancelled() {
            return Err(AppError::Cancelled);
        }
        if apply_event(&event, sink, usage, stop_reason)? {
            return Ok(true);
        }
    }
    Ok(false)
}

struct SseEvent {
    name: String,
    data: String,
}

fn take_events(buffer: &mut Vec<u8>) -> Vec<SseEvent> {
    let mut events = Vec::new();
    while let Some((at, width)) = find_separator(buffer) {
        let block: Vec<u8> = buffer.drain(..at + width).collect();
        let text = String::from_utf8_lossy(&block[..at]);
        events.push(parse_sse_block(&text));
    }
    events
}

fn find_separator(bytes: &[u8]) -> Option<(usize, usize)> {
    bytes.windows(2).enumerate().find_map(|(index, pair)| {
        if pair == b"\n\n" {
            Some((index, 2))
        } else if pair == b"\r\n" && bytes.get(index..index + 4) == Some(b"\r\n\r\n") {
            Some((index, 4))
        } else {
            None
        }
    })
}

fn parse_sse_block(block: &str) -> SseEvent {
    let mut name = String::new();
    let mut data = String::new();
    for line in block.split(['\n', '\r']) {
        let line = line.trim_end_matches('\r');
        if let Some(value) = line.strip_prefix("event:") {
            name = value.trim().to_string();
        } else if let Some(value) = line.strip_prefix("data:") {
            if !data.is_empty() {
                data.push('\n');
            }
            data.push_str(value.trim_start());
        }
    }
    SseEvent { name, data }
}

fn apply_event(
    event: &SseEvent,
    sink: &mut dyn StreamSink,
    usage: &mut Usage,
    stop_reason: &mut String,
) -> Result<bool, AppError> {
    if event.name == "ping" || event.data.is_empty() {
        return Ok(false);
    }
    let Ok(parsed) = serde_json::from_str::<StreamEvent>(&event.data) else {
        return Ok(false);
    };
    let kind = parsed.kind.as_deref().unwrap_or(event.name.as_str());
    match kind {
        "message_start" => {
            if let Some(tokens) = parsed
                .message
                .as_ref()
                .and_then(|message| message.usage.as_ref())
                .and_then(|usage| usage.input_tokens)
            {
                usage.prompt_tokens = Some(tokens);
            }
        }
        "content_block_delta" => {
            if let Some(delta) = parsed.delta.as_ref()
                && delta.kind.as_deref() == Some("text_delta")
                && let Some(text) = delta.text.as_deref()
                && !text.is_empty()
            {
                sink.delta(text);
            }
        }
        "message_delta" => {
            if let Some(tokens) = parsed.usage.as_ref().and_then(|usage| usage.output_tokens) {
                usage.completion_tokens = Some(tokens);
            }
            if let Some(reason) = parsed
                .delta
                .as_ref()
                .and_then(|delta| delta.stop_reason.clone())
            {
                *stop_reason = reason;
            }
        }
        "message_stop" => return Ok(true),
        "error" => {
            let error_type = parsed
                .error
                .as_ref()
                .and_then(|error| error.kind.clone())
                .unwrap_or_default();
            let message = parsed
                .error
                .as_ref()
                .and_then(|error| error.message.clone())
                .unwrap_or_default();
            return Err(map_error_type(&error_type, &message));
        }
        _ => {}
    }
    Ok(false)
}

#[derive(Deserialize)]
struct StreamEvent {
    #[serde(rename = "type")]
    kind: Option<String>,
    message: Option<StartedMessage>,
    delta: Option<StreamDelta>,
    usage: Option<TokenUsage>,
    error: Option<ApiError>,
}

#[derive(Deserialize)]
struct StartedMessage {
    usage: Option<TokenUsage>,
}

#[derive(Deserialize)]
struct StreamDelta {
    #[serde(rename = "type")]
    kind: Option<String>,
    text: Option<String>,
    stop_reason: Option<String>,
}

#[derive(Deserialize)]
struct TokenUsage {
    input_tokens: Option<i64>,
    output_tokens: Option<i64>,
}

#[derive(Deserialize)]
struct ApiError {
    #[serde(rename = "type")]
    kind: Option<String>,
    message: Option<String>,
}

struct ModelPage {
    models: Vec<ModelInfo>,
    has_more: bool,
    last_id: Option<String>,
}

fn parse_model_page(body: &str) -> Result<ModelPage, AppError> {
    let parsed: ModelsBody = serde_json::from_str(body).map_err(|_| {
        crate::security::record("anthropic model list could not be read");
        AppError::ProviderUnavailable
    })?;
    let models = parsed
        .data
        .into_iter()
        .filter_map(|row| {
            let id = row.id.trim().to_string();
            if safe_model(&id).is_err() {
                return None;
            }
            let display_name = row.display_name.filter(|name| !name.trim().is_empty());
            Some(ModelInfo { id, display_name })
        })
        .collect();
    Ok(ModelPage {
        models,
        has_more: parsed.has_more,
        last_id: parsed.last_id,
    })
}

#[derive(Deserialize)]
struct ModelsBody {
    #[serde(default)]
    data: Vec<ModelRow>,
    #[serde(default)]
    has_more: bool,
    last_id: Option<String>,
}

#[derive(Deserialize)]
struct ModelRow {
    id: String,
    display_name: Option<String>,
}

fn safe_model(model: &str) -> Result<String, AppError> {
    let ok = !model.is_empty()
        && model.len() <= 128
        && model
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '.' || ch == '_' || ch == '-');
    if ok {
        Ok(model.to_string())
    } else {
        Err(AppError::InvalidConfig)
    }
}

fn map_failure(status: u16, body: &str, request_id: &str) -> AppError {
    if request_id.is_empty() {
        crate::security::record(&format!("anthropic HTTP {status}"));
    } else {
        crate::security::record(&format!("anthropic HTTP {status} request {request_id}"));
    }
    if status == 400 && body.to_ascii_lowercase().contains("credit") {
        return AppError::PaymentRequired;
    }
    let error_type = serde_json::from_str::<ErrorBody>(body)
        .ok()
        .and_then(|parsed| parsed.error)
        .and_then(|error| error.kind)
        .unwrap_or_default();
    match status {
        401 | 403 => AppError::InvalidKey,
        402 => AppError::PaymentRequired,
        429 => AppError::RateLimit,
        529 => AppError::ProviderUnavailable,
        500..=599 => AppError::ProviderUnavailable,
        _ => map_error_type(&error_type, body),
    }
}

fn map_error_type(error_type: &str, body: &str) -> AppError {
    match error_type {
        "authentication_error" | "permission_error" => AppError::InvalidKey,
        "billing_error" => AppError::PaymentRequired,
        "rate_limit_error" => AppError::RateLimit,
        "overloaded_error" | "api_error" => AppError::ProviderUnavailable,
        "invalid_request_error" if body.to_ascii_lowercase().contains("credit") => {
            AppError::PaymentRequired
        }
        _ => AppError::InvalidConfig,
    }
}

#[derive(Deserialize)]
struct ErrorBody {
    error: Option<ApiError>,
}

fn header_token(value: Option<&str>) -> String {
    let Some(value) = value else {
        return String::new();
    };
    let token = value.trim();
    if token.len() <= 128
        && token
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    {
        token.to_string()
    } else {
        String::new()
    }
}

async fn cancel_signal(cancel: &CancelToken) {
    loop {
        if cancel.is_cancelled() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;

    use super::{
        ANTHROPIC_ROOT, ClaudeProvider, allowed_root, apply_event, shape_messages, take_events,
    };
    use crate::error::AppError;
    use crate::providers::{AiProvider, CancelToken, ChatRequest, ChatTurn, StreamSink};

    const FIXTURE: &str = "sk-ant-api03-test-fixture-key-9f3a";

    #[test]
    fn only_the_anthropic_host_is_allowed_outside_tests() {
        assert!(allowed_root(ANTHROPIC_ROOT, false));
        assert!(!allowed_root("http://api.anthropic.com", false));
        assert!(!allowed_root("https://api.anthropic.com.evil", false));
        assert!(!allowed_root("https://example.com", false));
        assert!(allowed_root("http://127.0.0.1:9", true));
    }

    #[test]
    fn a_rejected_key_does_not_echo_the_secret() {
        let error = ClaudeProvider::with_base(&serve(
            401,
            r#"{"type":"error","error":{"type":"authentication_error","message":"bad sk-ant-api03-test-fixture-key-9f3a"}}"#,
        ))
        .test_key(FIXTURE)
        .unwrap_err();
        assert_eq!(error, AppError::InvalidKey);
        assert!(!error.to_string().contains(FIXTURE));
        assert!(!error.to_string().contains("sk-ant"));
    }

    #[test]
    fn credit_and_overload_use_the_existing_messages() {
        let payment = ClaudeProvider::with_base(&serve(
            400,
            r#"{"type":"error","error":{"type":"invalid_request_error","message":"credit balance is too low"}}"#,
        ))
        .list_models(FIXTURE)
        .unwrap_err();
        assert_eq!(payment, AppError::PaymentRequired);
        let busy = ClaudeProvider::with_base(&serve(
            529,
            r#"{"type":"error","error":{"type":"overloaded_error","message":"overloaded"}}"#,
        ))
        .list_models(FIXTURE)
        .unwrap_err();
        assert_eq!(busy, AppError::ProviderUnavailable);
        let limited = ClaudeProvider::with_base(&serve(
            429,
            r#"{"type":"error","error":{"type":"rate_limit_error","message":"slow down"}}"#,
        ))
        .list_models(FIXTURE)
        .unwrap_err();
        assert_eq!(limited, AppError::RateLimit);
    }

    #[test]
    fn models_keep_the_display_name() {
        let body = r#"{"data":[{"id":"claude-haiku","display_name":"Claude Haiku","type":"model"}],"has_more":false,"last_id":"claude-haiku"}"#;
        let models = ClaudeProvider::with_base(&serve(200, body))
            .list_models(FIXTURE)
            .unwrap();
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].id, "claude-haiku");
        assert_eq!(models[0].display_name.as_deref(), Some("Claude Haiku"));
    }

    #[test]
    fn a_short_stream_returns_text_and_the_last_usage() {
        let body = "\
event: message_start\n\
data: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":4,\"output_tokens\":1}}}\n\n\
event: content_block_delta\n\
data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"Hel\"}}\n\n\
event: content_block_delta\n\
data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"lo\"}}\n\n\
event: ping\n\
data: {\"type\":\"ping\"}\n\n\
event: content_block_delta\n\
data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"thinking_delta\",\"thinking\":\"secret\"}}\n\n\
event: message_delta\n\
data: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"end_turn\"},\"usage\":{\"output_tokens\":2}}\n\n\
event: message_delta\n\
data: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"end_turn\"},\"usage\":{\"output_tokens\":5}}\n\n\
event: message_stop\n\
data: {\"type\":\"message_stop\"}\n\n";
        let mut sink = Collect::default();
        let usage = ClaudeProvider::with_base(&serve(200, body))
            .stream_chat(FIXTURE, &sample_request(), &mut sink, &CancelToken::new())
            .unwrap();
        assert_eq!(sink.text, "Hello");
        assert_eq!(usage.prompt_tokens, Some(4));
        assert_eq!(usage.completion_tokens, Some(5));
    }

    #[test]
    fn a_length_limit_is_noted_and_an_error_event_fails_the_turn() {
        let body = "\
event: content_block_delta\n\
data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"Part\"}}\n\n\
event: message_delta\n\
data: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"max_tokens\"},\"usage\":{\"output_tokens\":9}}\n\n\
event: message_stop\n\
data: {\"type\":\"message_stop\"}\n\n";
        let mut sink = Collect::default();
        ClaudeProvider::with_base(&serve(200, body))
            .stream_chat(FIXTURE, &sample_request(), &mut sink, &CancelToken::new())
            .unwrap();
        assert!(sink.text.contains("Part"));
        assert!(sink.text.contains("Reached the length limit."));

        let failed = "\
event: content_block_delta\n\
data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"Part\"}}\n\n\
event: error\n\
data: {\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\",\"message\":\"busy\"}}\n\n";
        let error = ClaudeProvider::with_base(&serve(200, failed))
            .stream_chat(
                FIXTURE,
                &sample_request(),
                &mut Collect::default(),
                &CancelToken::new(),
            )
            .unwrap_err();
        assert_eq!(error, AppError::ProviderUnavailable);
    }

    #[test]
    fn a_split_event_waits_for_the_blank_line() {
        let mut buffer = b"event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"Hel".to_vec();
        assert!(take_events(&mut buffer).is_empty());
        buffer.extend_from_slice(b"lo\"}}\n\n");
        let events = take_events(&mut buffer);
        assert_eq!(events.len(), 1);
        let mut sink = Collect::default();
        let mut usage = crate::providers::Usage::default();
        let mut stop = String::new();
        apply_event(&events[0], &mut sink, &mut usage, &mut stop).unwrap();
        assert_eq!(sink.text, "Hello");
    }

    #[test]
    fn messages_merge_same_roles_and_start_with_the_user() {
        let turns = vec![
            ChatTurn {
                role: "assistant".to_string(),
                content: "skip".to_string(),
            },
            ChatTurn {
                role: "user".to_string(),
                content: "One".to_string(),
            },
            ChatTurn {
                role: "user".to_string(),
                content: "Two".to_string(),
            },
            ChatTurn {
                role: "assistant".to_string(),
                content: " ".to_string(),
            },
            ChatTurn {
                role: "system".to_string(),
                content: "Be brief.".to_string(),
            },
        ];
        let (system, messages) = shape_messages(&turns).unwrap();
        assert_eq!(system.as_deref(), Some("Be brief."));
        assert_eq!(messages.len(), 1);
        assert_eq!(messages[0].role, "user");
        assert_eq!(messages[0].content, "One\n\nTwo");
    }

    #[test]
    fn the_request_uses_max_tokens_and_leaves_out_the_key() {
        let request = sample_request();
        let body = super::outbound_body("claude-haiku", &request).unwrap();
        let text = serde_json::to_string(&body).unwrap();
        assert!(text.contains("\"max_tokens\":4096"));
        assert!(text.contains("\"stream\":true"));
        assert!(!text.contains(FIXTURE));
        assert!(!text.contains("temperature"));
    }

    fn sample_request() -> ChatRequest {
        ChatRequest {
            model: "claude-haiku".to_string(),
            messages: vec![ChatTurn {
                role: "user".to_string(),
                content: "Hi".to_string(),
            }],
            image: None,
        }
    }

    #[derive(Default)]
    struct Collect {
        text: String,
    }

    impl StreamSink for Collect {
        fn delta(&mut self, text: &str) {
            self.text.push_str(text);
        }
    }

    fn serve(status: u16, body: &str) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let body = body.to_string();
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buffer = [0_u8; 8192];
            let _ = stream.read(&mut buffer);
            let response = format!(
                "HTTP/1.1 {status} OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = stream.write_all(response.as_bytes());
        });
        format!("http://{address}")
    }
}

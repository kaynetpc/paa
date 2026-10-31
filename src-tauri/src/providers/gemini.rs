use std::time::Duration;

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use zeroize::Zeroize;

use crate::error::AppError;

use super::{AiProvider, CancelToken, ChatRequest, ModelInfo, StreamSink, Usage};

const GEMINI_ROOT: &str = "https://generativelanguage.googleapis.com/v1beta";

pub struct GeminiProvider {
    root: String,
    agent: ureq::Agent,
}

impl GeminiProvider {
    pub fn new() -> Self {
        Self::build(GEMINI_ROOT, Duration::from_secs(20))
    }

    fn build(root: &str, timeout: Duration) -> Self {
        let agent = ureq::AgentBuilder::new().timeout(timeout).build();
        Self {
            root: root.trim_end_matches('/').to_string(),
            agent,
        }
    }

    #[cfg(test)]
    pub(crate) fn with_base(base: &str) -> Self {
        assert!(
            base.starts_with("http://127.0.0.1:"),
            "refusing a non-local provider host"
        );
        Self::build(base, Duration::from_secs(5))
    }

    fn models_url(&self) -> String {
        format!("{}/models", self.root)
    }
}

impl AiProvider for GeminiProvider {
    fn id(&self) -> &'static str {
        "gemini"
    }

    fn test_key(&self, key: &str) -> Result<(), AppError> {
        let status = self.fetch_models(key)?;
        if (200..300).contains(&status) {
            Ok(())
        } else {
            Err(map_status(status))
        }
    }

    fn list_models(&self, key: &str) -> Result<Vec<ModelInfo>, AppError> {
        let mut api_key = key.to_string();
        let result = self
            .agent
            .get(&self.models_url())
            .set("x-goog-api-key", &api_key)
            .call();
        api_key.zeroize();
        match result {
            Ok(response) => {
                let body = response
                    .into_string()
                    .map_err(|_| AppError::ProviderUnavailable)?;
                parse_models(&body)
            }
            Err(ureq::Error::Status(status, response)) => {
                let _body = response.into_string();
                Err(map_status(status))
            }
            Err(ureq::Error::Transport(_)) => Err(AppError::Network),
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

impl GeminiProvider {
    fn fetch_models(&self, key: &str) -> Result<u16, AppError> {
        let mut api_key = key.to_string();
        let result = self
            .agent
            .get(&self.models_url())
            .set("x-goog-api-key", &api_key)
            .call();
        api_key.zeroize();
        match result {
            Ok(response) => {
                let status = response.status();
                let body = response
                    .into_string()
                    .map_err(|_| AppError::ProviderUnavailable)?;
                if (200..300).contains(&status) {
                    parse_models(&body)?;
                }
                Ok(status)
            }
            Err(ureq::Error::Status(status, response)) => {
                let _body = response.into_string();
                Ok(status)
            }
            Err(ureq::Error::Transport(_)) => Err(AppError::Network),
        }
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
        .connect_timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| AppError::Unexpected)?;
    let url = format!("{root}/models/{model}:streamGenerateContent?alt=sse");
    let body = outbound_body(request)?;
    let mut api_key = key.to_string();
    let pending = client
        .post(&url)
        .header("x-goog-api-key", api_key.as_str())
        .header("Content-Type", "application/json")
        .body(body)
        .send();
    api_key.zeroize();
    let response = pending.await.map_err(|_| {
        crate::security::record("gemini stream failed");
        AppError::Network
    })?;
    let status = response.status();
    if !status.is_success() {
        let _body = response.bytes().await;
        return Err(map_status(status.as_u16()));
    }
    let mut stream = response.bytes_stream();
    let mut buffer = Vec::new();
    let mut usage = Usage::default();
    loop {
        tokio::select! {
            biased;
            () = cancel_signal(cancel) => return Err(AppError::Cancelled),
            next = stream.next() => {
                match next {
                    None => break,
                    Some(Err(_)) => {
                        crate::security::record("gemini stream failed");
                        return Err(AppError::Network);
                    }
                    Some(Ok(chunk)) => {
                        buffer.extend_from_slice(&chunk);
                        if consume_lines(&mut buffer, sink, cancel, &mut usage)? {
                            return Ok(usage);
                        }
                    }
                }
            }
        }
    }
    if cancel.is_cancelled() {
        Err(AppError::Cancelled)
    } else {
        Ok(usage)
    }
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

fn outbound_body(request: &ChatRequest) -> Result<Vec<u8>, AppError> {
    #[derive(Serialize)]
    struct Body<'a> {
        contents: Vec<Content<'a>>,
    }
    #[derive(Serialize)]
    struct Content<'a> {
        role: &'static str,
        parts: [Part<'a>; 1],
    }
    #[derive(Serialize)]
    struct Part<'a> {
        text: &'a str,
    }
    let mut contents = Vec::new();
    for turn in &request.messages {
        if turn.content.is_empty() {
            continue;
        }
        let role = match turn.role.as_str() {
            "assistant" => "model",
            _ => "user",
        };
        contents.push(Content {
            role,
            parts: [Part {
                text: &turn.content,
            }],
        });
    }
    let bytes = serde_json::to_vec(&Body { contents }).map_err(|_| AppError::Unexpected)?;
    super::vision::patch(bytes, request.image.as_deref(), super::vision::attach_gemini)
}

async fn cancel_signal(cancel: &CancelToken) {
    loop {
        if cancel.is_cancelled() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

fn consume_lines(
    buffer: &mut Vec<u8>,
    sink: &mut dyn StreamSink,
    cancel: &CancelToken,
    usage: &mut Usage,
) -> Result<bool, AppError> {
    while let Some(index) = buffer.iter().position(|byte| *byte == b'\n') {
        if cancel.is_cancelled() {
            return Err(AppError::Cancelled);
        }
        let line: Vec<u8> = buffer.drain(..=index).collect();
        let line = String::from_utf8(line).map_err(|_| AppError::ProviderUnavailable)?;
        apply_sse_line(&line, sink, usage)?;
        if cancel.is_cancelled() {
            return Err(AppError::Cancelled);
        }
    }
    Ok(false)
}

fn apply_sse_line(
    line: &str,
    sink: &mut dyn StreamSink,
    usage: &mut Usage,
) -> Result<(), AppError> {
    let line = line.trim_end_matches(['\r', '\n']);
    if line.is_empty() || line.starts_with(':') {
        return Ok(());
    }
    let Some(data) = line.strip_prefix("data:") else {
        return Ok(());
    };
    let data = data.trim_start();
    let chunk: StreamChunk = serde_json::from_str(data).map_err(|_| {
        crate::security::record("gemini stream chunk could not be read");
        AppError::ProviderUnavailable
    })?;
    if let Some(body) = chunk.usage_metadata {
        usage.prompt_tokens = body.prompt_token_count.or(usage.prompt_tokens);
        usage.completion_tokens = body.candidates_token_count.or(usage.completion_tokens);
    }
    if let Some(candidates) = chunk.candidates {
        for candidate in candidates {
            let Some(parts) = candidate.content.and_then(|content| content.parts) else {
                continue;
            };
            for part in parts {
                if let Some(text) = part.text
                    && !text.is_empty()
                {
                    sink.delta(&text);
                }
            }
        }
    }
    Ok(())
}

fn map_status(status: u16) -> AppError {
    crate::security::record(&format!("gemini responded with HTTP {status}"));
    match status {
        400 | 401 | 403 => AppError::InvalidKey,
        402 => AppError::PaymentRequired,
        429 => AppError::RateLimit,
        500..=599 => AppError::ProviderUnavailable,
        _ => AppError::InvalidConfig,
    }
}

fn parse_models(body: &str) -> Result<Vec<ModelInfo>, AppError> {
    let parsed: ModelsBody = serde_json::from_str(body).map_err(|_| {
        crate::security::record("gemini model list could not be read");
        AppError::ProviderUnavailable
    })?;
    let mut models: Vec<ModelInfo> = parsed
        .models
        .into_iter()
        .filter(|row| {
            row.supported_generation_methods
                .iter()
                .any(|method| method == "generateContent" || method == "streamGenerateContent")
        })
        .filter_map(|row| {
            let id = row
                .name
                .strip_prefix("models/")
                .unwrap_or(row.name.as_str())
                .to_string();
            (!id.is_empty()).then_some(ModelInfo {
                id,
                display_name: None,
            })
        })
        .collect();
    models.sort_by(|left, right| left.id.cmp(&right.id));
    models.dedup();
    Ok(models)
}

#[derive(Deserialize)]
struct ModelsBody {
    models: Vec<ModelRow>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ModelRow {
    name: String,
    #[serde(default)]
    supported_generation_methods: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StreamChunk {
    #[serde(default)]
    candidates: Option<Vec<Candidate>>,
    usage_metadata: Option<UsageMeta>,
}

#[derive(Deserialize)]
struct Candidate {
    content: Option<CandidateContent>,
}

#[derive(Deserialize)]
struct CandidateContent {
    parts: Option<Vec<CandidatePart>>,
}

#[derive(Deserialize)]
struct CandidatePart {
    text: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UsageMeta {
    prompt_token_count: Option<i64>,
    candidates_token_count: Option<i64>,
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;

    use super::{GeminiProvider, outbound_body};
    use crate::error::AppError;
    use crate::providers::{AiProvider, CancelToken, ChatRequest, ChatTurn, StreamSink};

    const FIXTURE: &str = "AIzaTestFixtureKey1234567890123";

    #[test]
    fn list_models_keeps_generation_models() {
        let body = r#"{"models":[
            {"name":"models/gemini-2.0-flash","supportedGenerationMethods":["generateContent","streamGenerateContent"]},
            {"name":"models/embedding-001","supportedGenerationMethods":["embedContent"]}
        ]}"#;
        let models = GeminiProvider::with_base(&serve(200, body))
            .list_models(FIXTURE)
            .unwrap();
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].id, "gemini-2.0-flash");
    }

    #[test]
    fn a_rejected_key_does_not_echo_the_secret() {
        let error = GeminiProvider::with_base(&serve(
            400,
            r#"{"error":{"message":"bad AIzaTestFixtureKey1234567890123"}}"#,
        ))
        .test_key(FIXTURE)
        .unwrap_err();
        assert_eq!(error, AppError::InvalidKey);
        assert!(!error.to_string().contains(FIXTURE));
    }

    #[test]
    fn a_short_stream_returns_text_and_usage() {
        let body = "\
data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"Hel\"}]}}]}\n\n\
data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"lo\"}]}}],\"usageMetadata\":{\"promptTokenCount\":3,\"candidatesTokenCount\":2}}\n\n";
        let mut sink = Collect::default();
        let usage = GeminiProvider::with_base(&serve(200, body))
            .stream_chat(FIXTURE, &sample_request(), &mut sink, &CancelToken::new())
            .unwrap();
        assert_eq!(sink.text, "Hello");
        assert_eq!(usage.prompt_tokens, Some(3));
        assert_eq!(usage.completion_tokens, Some(2));
    }

    #[test]
    fn chat_body_uses_the_model_role_and_omits_the_key() {
        let body = outbound_body(&sample_request()).unwrap();
        let text = String::from_utf8(body).unwrap();
        assert!(text.contains("\"role\":\"model\""));
        assert!(!text.contains(FIXTURE));
        let error = GeminiProvider::with_base("http://127.0.0.1:9")
            .stream_chat(
                FIXTURE,
                &ChatRequest {
                    model: "bad/model".to_string(),
                    messages: vec![],
                    image: None,
                },
                &mut Collect::default(),
                &CancelToken::new(),
            )
            .unwrap_err();
        assert_eq!(error, AppError::InvalidConfig);
    }

    fn sample_request() -> ChatRequest {
        ChatRequest {
            model: "gemini-2.0-flash".to_string(),
            messages: vec![
                ChatTurn {
                    role: "user".to_string(),
                    content: "Hi".to_string(),
                },
                ChatTurn {
                    role: "assistant".to_string(),
                    content: "Hello".to_string(),
                },
            ],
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

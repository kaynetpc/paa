use std::time::Duration;

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use zeroize::Zeroize;

use crate::error::AppError;

use super::{AiProvider, CancelToken, ChatRequest, ChatTurn, ModelInfo, StreamSink, Usage};

const OPENAI_ROOT: &str = "https://api.openai.com/v1";
const OPENROUTER_ROOT: &str = "https://openrouter.ai/api/v1";
const GROQ_ROOT: &str = "https://api.groq.com/openai/v1";

pub struct OpenAiProvider {
    id: &'static str,
    root: String,
    agent: ureq::Agent,
    headers: &'static [(&'static str, &'static str)],
}

impl OpenAiProvider {
    pub fn new() -> Self {
        Self::named("openai", OPENAI_ROOT, &[], Duration::from_secs(20))
    }

    pub fn openrouter() -> Self {
        Self::named(
            "openrouter",
            OPENROUTER_ROOT,
            &[("X-Title", "PAA")],
            Duration::from_secs(20),
        )
    }

    pub fn groq() -> Self {
        Self::named("groq", GROQ_ROOT, &[], Duration::from_secs(20))
    }

    fn named(
        id: &'static str,
        root: &str,
        headers: &'static [(&'static str, &'static str)],
        timeout: Duration,
    ) -> Self {
        let agent = ureq::AgentBuilder::new().timeout(timeout).build();
        Self {
            id,
            root: root.trim_end_matches('/').to_string(),
            agent,
            headers,
        }
    }

    #[cfg(test)]
    pub(crate) fn with_base(base: &str) -> Self {
        assert!(
            base.starts_with("http://127.0.0.1:") || base.starts_with("https://api.openai.com"),
            "refusing a non-local provider host"
        );
        let root = format!("{}/v1", base.trim_end_matches('/'));
        Self::named("openai", &root, &[], Duration::from_secs(5))
    }

    fn models_url(&self) -> String {
        format!("{}/models", self.root)
    }

    fn authorize(&self, request: ureq::Request, authorization: &str) -> ureq::Request {
        let mut request = request.set("Authorization", authorization);
        for (name, value) in self.headers {
            request = request.set(name, value);
        }
        request
    }

    fn get_models(&self, key: &str) -> Result<u16, AppError> {
        let mut authorization = format!("Bearer {key}");
        let url = self.models_url();
        let result = self.authorize(self.agent.get(&url), &authorization).call();
        authorization.zeroize();
        match result {
            Ok(response) => {
                let status = response.status();
                let body = response
                    .into_string()
                    .map_err(|_| AppError::ProviderUnavailable)?;
                if (200..300).contains(&status) {
                    parse_models(self.id, &body)?;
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

impl AiProvider for OpenAiProvider {
    fn id(&self) -> &'static str {
        self.id
    }

    fn test_key(&self, key: &str) -> Result<(), AppError> {
        let status = self.get_models(key)?;
        if (200..300).contains(&status) {
            Ok(())
        } else {
            Err(map_status(self.id, status))
        }
    }

    fn list_models(&self, key: &str) -> Result<Vec<ModelInfo>, AppError> {
        let mut authorization = format!("Bearer {key}");
        let url = self.models_url();
        let result = self.authorize(self.agent.get(&url), &authorization).call();
        authorization.zeroize();
        match result {
            Ok(response) => {
                let body = response
                    .into_string()
                    .map_err(|_| AppError::ProviderUnavailable)?;
                parse_models(self.id, &body)
            }
            Err(ureq::Error::Status(status, response)) => {
                let _body = response.into_string();
                Err(map_status(self.id, status))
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
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_io()
            .enable_time()
            .build()
            .map_err(|_| AppError::Unexpected)?;
        runtime.block_on(read_stream(
            self.id,
            &self.root,
            self.headers,
            key,
            request,
            sink,
            cancel,
        ))
    }
}

async fn read_stream(
    provider: &str,
    root: &str,
    headers: &[(&str, &str)],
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
    let url = format!("{root}/chat/completions");
    let body = outbound_body(request)?;
    let mut authorization = format!("Bearer {key}");
    let mut pending = client
        .post(&url)
        .header("Authorization", authorization.as_str())
        .header("Content-Type", "application/json");
    for (name, value) in headers {
        pending = pending.header(*name, *value);
    }
    let pending = pending.body(body).send();
    authorization.zeroize();
    let response = pending.await.map_err(|_| {
        crate::security::record(&format!("{provider} stream failed"));
        AppError::Network
    })?;
    let status = response.status();
    if !status.is_success() {
        let _body = response.bytes().await;
        return Err(map_status(provider, status.as_u16()));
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
                        crate::security::record(&format!("{provider} stream failed"));
                        return Err(AppError::Network);
                    }
                    Some(Ok(chunk)) => {
                        buffer.extend_from_slice(&chunk);
                        if consume_lines(provider, &mut buffer, sink, cancel, &mut usage)? {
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

fn outbound_body(request: &ChatRequest) -> Result<Vec<u8>, AppError> {
    #[derive(Serialize)]
    struct Body<'a> {
        model: &'a str,
        messages: &'a [ChatTurn],
        stream: bool,
        stream_options: UsageFlag,
    }
    #[derive(Serialize)]
    struct UsageFlag {
        include_usage: bool,
    }
    serde_json::to_vec(&Body {
        model: &request.model,
        messages: &request.messages,
        stream: true,
        stream_options: UsageFlag {
            include_usage: true,
        },
    })
    .map_err(|_| AppError::Unexpected)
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
    provider: &str,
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
        if apply_sse_line(provider, &line, sink, usage)? {
            return Ok(true);
        }
        if cancel.is_cancelled() {
            return Err(AppError::Cancelled);
        }
    }
    Ok(false)
}

fn apply_sse_line(
    provider: &str,
    line: &str,
    sink: &mut dyn StreamSink,
    usage: &mut Usage,
) -> Result<bool, AppError> {
    let line = line.trim_end_matches(['\r', '\n']);
    if line.is_empty() || line.starts_with(':') {
        return Ok(false);
    }
    let Some(data) = line.strip_prefix("data:") else {
        return Ok(false);
    };
    let data = data.trim_start();
    if data == "[DONE]" {
        return Ok(true);
    }
    let chunk: StreamChunk = serde_json::from_str(data).map_err(|_| {
        crate::security::record(&format!("{provider} stream chunk could not be read"));
        AppError::ProviderUnavailable
    })?;
    if let Some(body) = chunk.usage {
        usage.prompt_tokens = body.prompt_tokens.or(usage.prompt_tokens);
        usage.completion_tokens = body.completion_tokens.or(usage.completion_tokens);
    }
    if let Some(choices) = chunk.choices {
        for choice in choices {
            if let Some(text) = choice.delta.and_then(|delta| delta.content)
                && !text.is_empty()
            {
                sink.delta(&text);
            }
        }
    }
    Ok(false)
}

fn map_status(provider: &str, status: u16) -> AppError {
    crate::security::record(&format!("{provider} responded with HTTP {status}"));
    match status {
        401 | 403 => AppError::InvalidKey,
        402 => AppError::PaymentRequired,
        429 => AppError::RateLimit,
        500..=599 => AppError::ProviderUnavailable,
        _ => AppError::InvalidConfig,
    }
}

fn parse_models(provider: &str, body: &str) -> Result<Vec<ModelInfo>, AppError> {
    let parsed: ModelsBody = serde_json::from_str(body).map_err(|_| {
        crate::security::record(&format!("{provider} model list could not be read"));
        AppError::ProviderUnavailable
    })?;
    let mut models: Vec<ModelInfo> = parsed
        .data
        .into_iter()
        .filter(|row| !row.id.is_empty())
        .map(|row| ModelInfo {
            id: row.id,
            display_name: None,
        })
        .collect();
    models.sort_by(|left, right| left.id.cmp(&right.id));
    models.dedup();
    Ok(models)
}

#[derive(Deserialize)]
struct ModelsBody {
    data: Vec<ModelRow>,
}

#[derive(Deserialize)]
struct ModelRow {
    id: String,
}

#[derive(Deserialize)]
struct StreamChunk {
    #[serde(default)]
    choices: Option<Vec<StreamChoice>>,
    usage: Option<StreamUsageBody>,
}

#[derive(Deserialize)]
struct StreamChoice {
    delta: Option<StreamDelta>,
}

#[derive(Deserialize)]
struct StreamDelta {
    content: Option<String>,
}

#[derive(Deserialize)]
struct StreamUsageBody {
    prompt_tokens: Option<i64>,
    completion_tokens: Option<i64>,
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;

    use super::{OpenAiProvider, outbound_body};
    use crate::error::AppError;
    use crate::providers::{AiProvider, CancelToken, ChatRequest, ChatTurn, StreamSink};

    const FIXTURE: &str = "sk-test-fixture-key-9f3a";

    #[test]
    fn status_codes_map_without_echoing_the_key() {
        let rejected = serve(
            401,
            r#"{"error":{"message":"bad sk-test-fixture-key-9f3a"}}"#,
        );
        let provider = OpenAiProvider::with_base(&rejected);
        let error = provider.test_key(FIXTURE).unwrap_err();
        assert_eq!(error, AppError::InvalidKey);
        assert!(!error.to_string().contains(FIXTURE));

        let limited = serve(429, "{}");
        assert_eq!(
            OpenAiProvider::with_base(&limited)
                .test_key(FIXTURE)
                .unwrap_err(),
            AppError::RateLimit
        );

        let unpaid = serve(402, "{}");
        assert_eq!(
            OpenAiProvider::with_base(&unpaid)
                .test_key(FIXTURE)
                .unwrap_err(),
            AppError::PaymentRequired
        );

        let down = serve(503, "{}");
        assert_eq!(
            OpenAiProvider::with_base(&down)
                .list_models(FIXTURE)
                .unwrap_err(),
            AppError::ProviderUnavailable
        );
    }

    #[test]
    fn list_models_reads_ids_from_a_local_server() {
        let base = serve(200, r#"{"data":[{"id":"gpt-4o"},{"id":"gpt-4o-mini"}]}"#);
        let models = OpenAiProvider::with_base(&base)
            .list_models(FIXTURE)
            .unwrap();
        assert_eq!(
            models
                .iter()
                .map(|model| model.id.as_str())
                .collect::<Vec<_>>(),
            vec!["gpt-4o", "gpt-4o-mini"]
        );
    }

    #[test]
    fn a_closed_port_is_a_network_error() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        drop(listener);
        let error = OpenAiProvider::with_base(&format!("http://{address}"))
            .test_key(FIXTURE)
            .unwrap_err();
        assert_eq!(error, AppError::Network);
    }

    #[test]
    fn chat_body_streams_without_tools_or_the_key() {
        let body = outbound_body(&sample_request()).unwrap();
        let text = String::from_utf8(body).unwrap();
        assert!(text.contains("\"stream\":true"));
        assert!(!text.contains("tools"));
        assert!(!text.contains(FIXTURE));
    }

    #[test]
    fn a_short_stream_returns_text_and_usage() {
        let body = "\
data: {\"choices\":[{\"delta\":{\"content\":\"Hel\"}}]}\n\n\
data: {\"choices\":[{\"delta\":{\"content\":\"lo\"}}]}\n\n\
data: {\"choices\":[],\"usage\":{\"prompt_tokens\":3,\"completion_tokens\":2}}\n\n\
data: [DONE]\n\n";
        let provider = OpenAiProvider::with_base(&serve(200, body));
        let mut sink = Collect::default();
        let usage = provider
            .stream_chat(FIXTURE, &sample_request(), &mut sink, &CancelToken::new())
            .unwrap();
        assert_eq!(sink.text, "Hello");
        assert_eq!(usage.prompt_tokens, Some(3));
        assert_eq!(usage.completion_tokens, Some(2));
        assert!(!usage_debug(&usage).contains(FIXTURE));
    }

    #[test]
    fn cancel_keeps_only_the_text_already_received() {
        let body = "\
data: {\"choices\":[{\"delta\":{\"content\":\"Hel\"}}]}\n\n\
data: {\"choices\":[{\"delta\":{\"content\":\"NO\"}}]}\n\n\
data: [DONE]\n\n";
        let provider = OpenAiProvider::with_base(&serve(200, body));
        let cancel = CancelToken::new();
        let mut sink = Collect {
            text: String::new(),
            cancel: Some(cancel.clone()),
        };
        let error = provider
            .stream_chat(FIXTURE, &sample_request(), &mut sink, &cancel)
            .unwrap_err();
        assert_eq!(error, AppError::Cancelled);
        assert_eq!(sink.text, "Hel");
        assert!(!error.to_string().contains(FIXTURE));
    }

    #[test]
    fn stream_status_codes_stay_safe() {
        let rejected = serve(
            401,
            r#"{"error":{"message":"bad sk-test-fixture-key-9f3a"}}"#,
        );
        let error = OpenAiProvider::with_base(&rejected)
            .stream_chat(
                FIXTURE,
                &sample_request(),
                &mut Collect::default(),
                &CancelToken::new(),
            )
            .unwrap_err();
        assert_eq!(error, AppError::InvalidKey);
        assert!(!error.to_string().contains(FIXTURE));

        let limited = serve(429, "{}");
        assert_eq!(
            OpenAiProvider::with_base(&limited)
                .stream_chat(
                    FIXTURE,
                    &sample_request(),
                    &mut Collect::default(),
                    &CancelToken::new(),
                )
                .unwrap_err(),
            AppError::RateLimit
        );
    }

    fn sample_request() -> ChatRequest {
        ChatRequest {
            model: "gpt-4o-mini".to_string(),
            messages: vec![ChatTurn {
                role: "user".to_string(),
                content: "Hi".to_string(),
            }],
        }
    }

    fn usage_debug(usage: &crate::providers::Usage) -> String {
        format!("{usage:?}")
    }

    #[derive(Default)]
    struct Collect {
        text: String,
        cancel: Option<CancelToken>,
    }

    impl StreamSink for Collect {
        fn delta(&mut self, text: &str) {
            self.text.push_str(text);
            if let Some(cancel) = &self.cancel {
                cancel.cancel();
            }
        }
    }

    fn serve(status: u16, body: &str) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let body = body.to_string();
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buffer = [0_u8; 4096];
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

use std::time::Duration;

use serde::Deserialize;
use zeroize::Zeroize;

use crate::error::AppError;

use super::{AiProvider, ModelInfo};

const OPENAI_BASE: &str = "https://api.openai.com";

pub struct OpenAiProvider {
    base: String,
    agent: ureq::Agent,
}

impl OpenAiProvider {
    pub fn new() -> Self {
        Self::build(OPENAI_BASE, Duration::from_secs(20))
    }

    fn build(base: &str, timeout: Duration) -> Self {
        let agent = ureq::AgentBuilder::new().timeout(timeout).build();
        Self {
            base: base.trim_end_matches('/').to_string(),
            agent,
        }
    }

    #[cfg(test)]
    pub(crate) fn with_base(base: &str) -> Self {
        assert!(
            base.starts_with("http://127.0.0.1:") || base.starts_with(OPENAI_BASE),
            "refusing a non-local provider host"
        );
        Self::build(base, Duration::from_secs(5))
    }

    fn get_models(&self, key: &str) -> Result<u16, AppError> {
        let mut authorization = format!("Bearer {key}");
        let url = format!("{}/v1/models", self.base);
        let result = self
            .agent
            .get(&url)
            .set("Authorization", &authorization)
            .call();
        authorization.zeroize();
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

impl AiProvider for OpenAiProvider {
    fn id(&self) -> &'static str {
        "openai"
    }

    fn test_key(&self, key: &str) -> Result<(), AppError> {
        let status = self.get_models(key)?;
        if (200..300).contains(&status) {
            Ok(())
        } else {
            Err(map_status(status))
        }
    }

    fn list_models(&self, key: &str) -> Result<Vec<ModelInfo>, AppError> {
        let mut authorization = format!("Bearer {key}");
        let url = format!("{}/v1/models", self.base);
        let result = self
            .agent
            .get(&url)
            .set("Authorization", &authorization)
            .call();
        authorization.zeroize();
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
}

fn map_status(status: u16) -> AppError {
    crate::security::record(&format!("openai responded with HTTP {status}"));
    match status {
        401 | 403 => AppError::InvalidKey,
        429 => AppError::RateLimit,
        500..=599 => AppError::ProviderUnavailable,
        _ => AppError::InvalidConfig,
    }
}

fn parse_models(body: &str) -> Result<Vec<ModelInfo>, AppError> {
    let parsed: ModelsBody = serde_json::from_str(body).map_err(|_| {
        crate::security::record("openai model list could not be read");
        AppError::ProviderUnavailable
    })?;
    let mut models: Vec<ModelInfo> = parsed
        .data
        .into_iter()
        .filter(|row| !row.id.is_empty())
        .map(|row| ModelInfo { id: row.id })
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

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;

    use super::OpenAiProvider;
    use crate::error::AppError;
    use crate::providers::AiProvider;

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

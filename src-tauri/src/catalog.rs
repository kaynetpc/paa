use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderChoice {
    pub id: &'static str,
    pub name: &'static str,
}

pub const PROVIDERS: &[ProviderChoice] = &[
    ProviderChoice {
        id: "openai",
        name: "OpenAI",
    },
    ProviderChoice {
        id: "openrouter",
        name: "OpenRouter",
    },
    ProviderChoice {
        id: "groq",
        name: "Groq",
    },
    ProviderChoice {
        id: "gemini",
        name: "Gemini",
    },
    ProviderChoice {
        id: "anthropic",
        name: "Anthropic (Claude)",
    },
];

pub fn find(id: &str) -> Option<&'static ProviderChoice> {
    PROVIDERS.iter().find(|provider| provider.id == id)
}

pub fn account(id: &str) -> String {
    format!("provider:{id}")
}

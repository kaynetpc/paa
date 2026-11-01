use serde::Serialize;
use serde::ser::SerializeStruct;
use thiserror::Error;

/// Stable failure codes returned across IPC. Messages are safe to show.
///
/// Variants stay declared before the phases that return them, so the codes
/// do not drift. Construction warnings are suppressed until those call sites exist.
#[derive(Debug, Error, Clone, Copy, PartialEq, Eq)]
#[allow(dead_code)]
pub enum AppError {
    #[error("The provider rejected the API key.")]
    InvalidKey,
    #[error("The provider is unavailable.")]
    ProviderUnavailable,
    #[error("The network request failed.")]
    Network,
    #[error("The provider is rate limiting requests.")]
    RateLimit,
    #[error("The provider account needs credits for this request.")]
    PaymentRequired,
    #[error("The configuration is invalid.")]
    InvalidConfig,
    #[error("The project folder is not available.")]
    ProjectUnavailable,
    #[error("This provider cannot transcribe speech.")]
    SpeechUnsupported,
    #[error("Wake listening is not available on this computer.")]
    WakeUnavailable,
    #[error("The screen could not be captured.")]
    ScreenUnavailable,
    #[error("This model cannot see a screenshot. Switch to a model that can.")]
    VisionUnsupported,
    #[error("A response is already being generated.")]
    Busy,
    #[error("The local database request failed.")]
    Database,
    #[error("The response was interrupted.")]
    Interrupted,
    #[error("The response was stopped.")]
    Cancelled,
    #[error("Something unexpected went wrong.")]
    Unexpected,
}

impl AppError {
    pub fn known_code(code: &str) -> bool {
        Self::from_code(code).is_some()
    }

    fn from_code(code: &str) -> Option<Self> {
        Some(match code {
            "INVALID_KEY" => Self::InvalidKey,
            "PROVIDER_UNAVAILABLE" => Self::ProviderUnavailable,
            "NETWORK" => Self::Network,
            "RATE_LIMIT" => Self::RateLimit,
            "PAYMENT_REQUIRED" => Self::PaymentRequired,
            "INVALID_CONFIG" => Self::InvalidConfig,
            "PROJECT_UNAVAILABLE" => Self::ProjectUnavailable,
            "SPEECH_UNSUPPORTED" => Self::SpeechUnsupported,
            "WAKE_UNAVAILABLE" => Self::WakeUnavailable,
            "SCREEN_UNAVAILABLE" => Self::ScreenUnavailable,
            "VISION_UNSUPPORTED" => Self::VisionUnsupported,
            "BUSY" => Self::Busy,
            "DATABASE" => Self::Database,
            "INTERRUPTED" => Self::Interrupted,
            "CANCELLED" => Self::Cancelled,
            "UNEXPECTED" => Self::Unexpected,
            _ => return None,
        })
    }

    pub fn code(self) -> &'static str {
        match self {
            Self::InvalidKey => "INVALID_KEY",
            Self::ProviderUnavailable => "PROVIDER_UNAVAILABLE",
            Self::Network => "NETWORK",
            Self::RateLimit => "RATE_LIMIT",
            Self::PaymentRequired => "PAYMENT_REQUIRED",
            Self::InvalidConfig => "INVALID_CONFIG",
            Self::ProjectUnavailable => "PROJECT_UNAVAILABLE",
            Self::SpeechUnsupported => "SPEECH_UNSUPPORTED",
            Self::WakeUnavailable => "WAKE_UNAVAILABLE",
            Self::ScreenUnavailable => "SCREEN_UNAVAILABLE",
            Self::VisionUnsupported => "VISION_UNSUPPORTED",
            Self::Busy => "BUSY",
            Self::Database => "DATABASE",
            Self::Interrupted => "INTERRUPTED",
            Self::Cancelled => "CANCELLED",
            Self::Unexpected => "UNEXPECTED",
        }
    }
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        let mut state = serializer.serialize_struct("AppError", 2)?;
        state.serialize_field("code", self.code())?;
        state.serialize_field("message", &self.to_string())?;
        state.end()
    }
}

#[cfg(test)]
mod tests {
    use super::AppError;

    const VARIANTS: [AppError; 16] = [
        AppError::InvalidKey,
        AppError::ProviderUnavailable,
        AppError::Network,
        AppError::RateLimit,
        AppError::PaymentRequired,
        AppError::InvalidConfig,
        AppError::ProjectUnavailable,
        AppError::SpeechUnsupported,
        AppError::WakeUnavailable,
        AppError::ScreenUnavailable,
        AppError::VisionUnsupported,
        AppError::Busy,
        AppError::Database,
        AppError::Interrupted,
        AppError::Cancelled,
        AppError::Unexpected,
    ];

    #[test]
    fn codes_are_stable_and_unique() {
        let mut codes: Vec<&str> = VARIANTS.iter().map(|error| error.code()).collect();
        let before = codes.clone();
        codes.sort_unstable();
        codes.dedup();
        assert_eq!(codes.len(), VARIANTS.len());
        assert_eq!(
            before,
            vec![
                "INVALID_KEY",
                "PROVIDER_UNAVAILABLE",
                "NETWORK",
                "RATE_LIMIT",
                "PAYMENT_REQUIRED",
                "INVALID_CONFIG",
                "PROJECT_UNAVAILABLE",
                "SPEECH_UNSUPPORTED",
                "WAKE_UNAVAILABLE",
                "SCREEN_UNAVAILABLE",
                "VISION_UNSUPPORTED",
                "BUSY",
                "DATABASE",
                "INTERRUPTED",
                "CANCELLED",
                "UNEXPECTED",
            ]
        );
    }

    #[test]
    fn serializes_code_and_safe_message() {
        let value = serde_json::to_value(AppError::Unexpected).unwrap();
        assert_eq!(value["code"], "UNEXPECTED");
        assert_eq!(value["message"], "Something unexpected went wrong.");
        assert!(value.get("source").is_none());
    }
}

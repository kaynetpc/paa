const ERROR_TEXT: Record<string, string> = {
  INVALID_KEY: "The provider rejected the API key.",
  PROVIDER_UNAVAILABLE: "The provider is unavailable.",
  NETWORK: "The network request failed.",
  RATE_LIMIT: "The provider is rate limiting requests.",
  PAYMENT_REQUIRED: "The provider account needs credits for this request.",
  INVALID_CONFIG: "The configuration is invalid.",
  PROJECT_UNAVAILABLE: "The project folder is not available.",
  SPEECH_UNSUPPORTED: "This provider cannot transcribe speech.",
  WAKE_UNAVAILABLE: "Wake listening is not available on this computer.",
  SCREEN_UNAVAILABLE: "The screen could not be captured.",
  VISION_UNSUPPORTED: "This model cannot see a screenshot. Switch to a model that can.",
  BUSY: "A response is already being generated.",
  DATABASE: "The local database request failed.",
  INTERRUPTED: "The response was interrupted.",
  CANCELLED: "The response was stopped.",
  UNEXPECTED: "Something unexpected went wrong.",
};

const ERROR_HEADLINE: Record<string, string> = {
  PAYMENT_REQUIRED: "Your provider account has no credit",
  INVALID_KEY: "The key was not accepted",
  RATE_LIMIT: "Rate limit reached",
  NETWORK: "Can't reach the provider",
  PROJECT_UNAVAILABLE: "The project folder is not available",
  PROVIDER_UNAVAILABLE: "The provider is having trouble",
  VISION_UNSUPPORTED: "This model cannot see the screen",
};

export function messageError(code: string | null): string {
  if (!code) {
    return "";
  }
  return ERROR_TEXT[code] ?? ERROR_TEXT.UNEXPECTED;
}

export function errorHeadline(code: string | null): string {
  if (!code) {
    return "The reply did not finish";
  }
  return ERROR_HEADLINE[code] ?? "The reply did not finish";
}

export function errorOffersRetry(code: string | null): boolean {
  return code !== "PAYMENT_REQUIRED" && code !== "INVALID_KEY" && code !== "VISION_UNSUPPORTED";
}

export function errorMessage(error: unknown): string {
  const value = typeof error === "string" ? parseError(error) : error;
  if (value && typeof value === "object" && "message" in value) {
    const message = value.message;
    if (typeof message === "string" && message.trim()) {
      return message;
    }
  }
  if (typeof error === "string" && error.trim()) {
    return error;
  }
  return "Something unexpected went wrong.";
}

function parseError(error: string): unknown {
  try {
    return JSON.parse(error) as unknown;
  } catch {
    return error;
  }
}

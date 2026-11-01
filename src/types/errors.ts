export const APP_ERROR_CODES = [
  "INVALID_KEY",
  "PROVIDER_UNAVAILABLE",
  "NETWORK",
  "RATE_LIMIT",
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
] as const;

export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

export type AppErrorPayload = {
  code: AppErrorCode;
  message: string;
};

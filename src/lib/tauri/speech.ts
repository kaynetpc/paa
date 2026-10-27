import { invoke } from "@tauri-apps/api/core";

export function transcribeSpeech(
  conversationId: string,
  audioBase64: string,
  mime: string,
): Promise<string> {
  return invoke<string>("speech_transcribe", { conversationId, audioBase64, mime });
}

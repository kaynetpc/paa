const SPEECH_PROVIDERS = new Set(["openai", "groq"]);

export function canTranscribe(providerId: string): boolean {
  return SPEECH_PROVIDERS.has(providerId);
}

export function utteranceToSend(text: string, cancelled: boolean): string | null {
  const trimmed = text.trim();
  if (cancelled || trimmed === "") {
    return null;
  }
  return trimmed;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const size = 0x8000;
  for (let index = 0; index < bytes.length; index += size) {
    binary += String.fromCharCode(...bytes.subarray(index, index + size));
  }
  return btoa(binary);
}

export type Speaker = {
  speak: (text: string) => void;
  cancel: () => void;
};

export function speakReply(text: string, speaker: Speaker | null): boolean {
  const cleaned = text.trim();
  if (!speaker || cleaned === "") {
    return false;
  }
  speaker.cancel();
  speaker.speak(cleaned);
  return true;
}

export function stopSpeech(speaker: Speaker | null) {
  speaker?.cancel();
}

export function systemSpeaker(onEnd?: () => void): Speaker | null {
  const synth = window.speechSynthesis;
  if (!synth) {
    return null;
  }
  return {
    cancel: () => synth.cancel(),
    speak: (text) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.onend = () => onEnd?.();
      utterance.onerror = () => onEnd?.();
      synth.speak(utterance);
    },
  };
}

/// <reference types="vitest/globals" />
import { bytesToBase64, canTranscribe, speakReply, stopSpeech, utteranceToSend } from "./speech";

test("only openai and groq can transcribe", () => {
  expect(canTranscribe("openai")).toBe(true);
  expect(canTranscribe("groq")).toBe(true);
  expect(canTranscribe("anthropic")).toBe(false);
  expect(canTranscribe("gemini")).toBe(false);
  expect(canTranscribe("openrouter")).toBe(false);
});

test("a cancelled or empty transcript is not sent", () => {
  expect(utteranceToSend("  what is the code  ", false)).toBe("what is the code");
  expect(utteranceToSend("  what is the code  ", true)).toBeNull();
  expect(utteranceToSend("   ", false)).toBeNull();
});

test("audio bytes become base64 and stop cancels speech", () => {
  expect(bytesToBase64(new Uint8Array([72, 105]))).toBe("SGk=");
  const spoken: string[] = [];
  let cancelled = 0;
  const speaker = {
    speak: (text: string) => spoken.push(text),
    cancel: () => {
      cancelled += 1;
    },
  };
  expect(speakReply("  Hello there  ", speaker)).toBe(true);
  expect(spoken).toEqual(["Hello there"]);
  expect(cancelled).toBe(1);
  stopSpeech(speaker);
  expect(cancelled).toBe(2);
  expect(speakReply("   ", speaker)).toBe(false);
  expect(spoken).toEqual(["Hello there"]);
});

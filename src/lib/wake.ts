export type WakePhase = "off" | "waiting" | "hearing";

export type WakeStatus = {
  phase: WakePhase;
  phrase: string;
  pending: boolean;
};

const SPEECH_RMS = 0.02;
const QUIET_AFTER_SPEECH_MS = 1_200;
const NO_SPEECH_MS = 4_000;
const MAX_MS = 12_000;

export type CaptureState = {
  startedAt: number;
  speechAt: number | null;
  quietSince: number | null;
};

export function clockMs(): number {
  return Date.now();
}

export function listeningLabel(phase: WakePhase, phrase: string): string | null {
  const name = phrase.trim();
  if (phase === "off" || name === "") {
    return null;
  }
  return `Listening for ${name}`;
}

export function startCapture(now: number): CaptureState {
  return { startedAt: now, speechAt: null, quietSince: null };
}

export function rootMeanSquare(samples: ArrayLike<number>): number {
  if (samples.length === 0) {
    return 0;
  }
  let sum = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const value = samples[index] ?? 0;
    sum += value * value;
  }
  return Math.sqrt(sum / samples.length);
}

export function nextCapture(
  state: CaptureState,
  rms: number,
  now: number,
): { state: CaptureState; stop: boolean } {
  const speech = rms >= SPEECH_RMS;
  let speechAt = state.speechAt;
  let quietSince = state.quietSince;
  if (speech) {
    speechAt = now;
    quietSince = null;
  } else if (speechAt !== null && quietSince === null) {
    quietSince = now;
  }
  const elapsed = now - state.startedAt;
  const quietLong = quietSince !== null && now - quietSince >= QUIET_AFTER_SPEECH_MS;
  const noSpeech = speechAt === null && elapsed >= NO_SPEECH_MS;
  const tooLong = elapsed >= MAX_MS;
  return {
    state: { startedAt: state.startedAt, speechAt, quietSince },
    stop: quietLong || noSpeech || tooLong,
  };
}

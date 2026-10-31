import { bytesToBase64, canTranscribe } from "./speech";
import type { MeetingPhase } from "./meeting";
import { finishMeeting } from "./tauri/meetings";
import { wakeResume, wakeSuspend } from "./tauri/wake";

const LIMIT_MS = 3 * 60 * 1000;

type Listener = (phase: MeetingPhase) => void;

let phase: MeetingPhase = "off";
const listeners = new Set<Listener>();
let stream: MediaStream | null = null;
let recorder: MediaRecorder | null = null;
let chunks: Blob[] = [];
let timer = 0;
let stopping = false;

export function subscribeMeeting(listener: Listener): () => void {
  listeners.add(listener);
  listener(phase);
  return () => {
    listeners.delete(listener);
  };
}

function setPhase(next: MeetingPhase) {
  phase = next;
  for (const listener of listeners) {
    listener(next);
  }
}

export function startMeetingRecording(providerId: string): Promise<void> {
  if (phase === "recording") {
    return Promise.resolve();
  }
  if (!canTranscribe(providerId)) {
    return Promise.reject(new Error("This provider cannot transcribe speech."));
  }
  return navigator.mediaDevices.getUserMedia({ audio: true }).then(async (next) => {
    await wakeSuspend();
    try {
      stream = next;
      chunks = [];
      const media = new MediaRecorder(next);
      recorder = media;
      media.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
        }
      };
      media.start(1000);
      setPhase("recording");
      timer = window.setTimeout(() => {
        void finishMeetingRecording();
      }, LIMIT_MS);
    } catch (error) {
      next.getTracks().forEach((track) => track.stop());
      stream = null;
      recorder = null;
      try {
        await wakeResume();
      } catch {
        // Recording did not start, so the wake listener can stay as it was.
      }
      throw error;
    }
  });
}

export async function finishMeetingRecording(): Promise<void> {
  if (stopping || phase !== "recording" || !recorder) {
    return;
  }
  stopping = true;
  window.clearTimeout(timer);
  const media = recorder;
  const blob = await new Promise<Blob>((resolve) => {
    media.onstop = () => resolve(new Blob(chunks, { type: media.mimeType || "audio/webm" }));
    if (media.state === "inactive") {
      resolve(new Blob(chunks, { type: media.mimeType || "audio/webm" }));
      return;
    }
    media.stop();
  });
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  recorder = null;
  chunks = [];
  setPhase("saving");
  try {
    await wakeResume();
  } catch {
    // The clip is already closed. Saving the transcript still matters.
  }
  try {
    if (blob.size > 0) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await finishMeeting(bytesToBase64(bytes), blob.type || "audio/webm");
    }
  } finally {
    stopping = false;
    setPhase("off");
  }
}

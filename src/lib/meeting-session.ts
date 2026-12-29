import { bytesToBase64, canTranscribe } from "./speech";
import type { MeetingPhase } from "./meeting";
import { appendMeeting, finishMeetingRecord, startMeeting } from "./tauri/meetings";
import { wakeResume, wakeSuspend } from "./tauri/wake";

const MAX_DURATION_MS = 2 * 60 * 60 * 1000;
const CHUNK_INTERVAL_MS = 60 * 1000;

type Listener = (phase: MeetingPhase) => void;

let phase: MeetingPhase = "off";
const listeners = new Set<Listener>();
let stream: MediaStream | null = null;
let recorder: MediaRecorder | null = null;
let chunks: Blob[] = [];
let maxTimer = 0;
let chunkTimer = 0;
let stopping = false;
let meetingId: string | null = null;
let mimeType = "audio/webm";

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
      const meeting = await startMeeting();
      meetingId = meeting.id;

      stream = next;
      chunks = [];
      const media = new MediaRecorder(next);
      recorder = media;
      mimeType = media.mimeType || "audio/webm";
      media.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
        }
      };
      media.start(1000);
      setPhase("recording");
      maxTimer = window.setTimeout(() => {
        void finishMeetingRecording();
      }, MAX_DURATION_MS);
      chunkTimer = window.setInterval(() => {
        void transcribeChunk();
      }, CHUNK_INTERVAL_MS);
    } catch (error) {
      next.getTracks().forEach((track) => track.stop());
      stream = null;
      recorder = null;
      meetingId = null;
      try {
        await wakeResume();
      } catch {
        // best effort
      }
      throw error;
    }
  });
}

async function transcribeChunk(): Promise<void> {
  if (!recorder || !meetingId || recorder.state === "inactive") {
    return;
  }
  const collected = chunks.splice(0);
  if (collected.length === 0) {
    return;
  }
  const blob = new Blob(collected, { type: mimeType });
  if (blob.size === 0) {
    return;
  }
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    await appendMeeting(meetingId, bytesToBase64(bytes), blob.type || "audio/webm");
  } catch {
    // Put chunks back if transcription fails so they can be retried
    chunks.unshift(...collected);
  }
}

export async function finishMeetingRecording(): Promise<void> {
  if (stopping || phase !== "recording" || !recorder) {
    return;
  }
  stopping = true;
  window.clearTimeout(maxTimer);
  window.clearInterval(chunkTimer);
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
    // best effort
  }
  const id = meetingId;
  meetingId = null;
  try {
    if (id && blob.size > 0) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await appendMeeting(id, bytesToBase64(bytes), blob.type || "audio/webm");
    }
    if (id) {
      await finishMeetingRecord(id);
    }
  } finally {
    stopping = false;
    setPhase("off");
  }
}

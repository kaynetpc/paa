export type ScreenSharingPhase = "off" | "sharing";

type Listener = (phase: ScreenSharingPhase) => void;

let phase: ScreenSharingPhase = "off";
const listeners = new Set<Listener>();
let stream: MediaStream | null = null;
let video: HTMLVideoElement | null = null;

const MAX_EDGE = 1280;

export function subscribeScreenSharing(listener: Listener): () => void {
  listeners.add(listener);
  listener(phase);
  return () => {
    listeners.delete(listener);
  };
}

function setPhase(next: ScreenSharingPhase) {
  phase = next;
  for (const listener of listeners) {
    listener(next);
  }
}

export function isScreenSharing(): boolean {
  return phase === "sharing";
}

export async function startScreenSharing(): Promise<void> {
  if (phase === "sharing") {
    return;
  }
  const display = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: 1 } },
    audio: false,
  });
  const track = display.getVideoTracks()[0];
  if (!track) {
    display.getTracks().forEach((t) => t.stop());
    throw new Error("No video track returned.");
  }
  track.addEventListener("ended", () => {
    stopScreenSharing();
  });
  stream = display;
  const el = document.createElement("video");
  el.srcObject = display;
  el.muted = true;
  el.playsInline = true;
  await el.play();
  video = el;
  setPhase("sharing");
}

export function stopScreenSharing(): void {
  if (phase === "off") {
    return;
  }
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  if (video) {
    video.pause();
    video.srcObject = null;
    video = null;
  }
  setPhase("off");
}

export function captureFrame(): string | null {
  if (!video || !stream || video.readyState < 2) {
    return null;
  }
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (vw === 0 || vh === 0) {
    return null;
  }
  const edge = Math.max(vw, vh);
  const scale = edge > MAX_EDGE ? MAX_EDGE / edge : 1;
  const cw = Math.round(vw * scale);
  const ch = Math.round(vh * scale);

  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return null;
  }
  ctx.drawImage(video, 0, 0, cw, ch);
  const dataUrl = canvas.toDataURL("image/png");
  const prefix = "data:image/png;base64,";
  if (!dataUrl.startsWith(prefix)) {
    return null;
  }
  return dataUrl.slice(prefix.length);
}

export function screenSharingLabel(phase: ScreenSharingPhase): string | null {
  if (phase === "sharing") {
    return "Sharing screen";
  }
  return null;
}

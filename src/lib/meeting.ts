export type MeetingPhase = "off" | "recording";

export function nextMeetingPhase(phase: MeetingPhase, event: "start" | "stop"): MeetingPhase {
  if (event === "stop") {
    return "off";
  }
  if (phase === "recording") {
    return phase;
  }
  return "recording";
}

export function recordingLabel(phase: MeetingPhase): string | null {
  if (phase === "recording") {
    return "Recording";
  }
  return null;
}

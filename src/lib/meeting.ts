export type MeetingPhase = "off" | "recording" | "saving";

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
    return "Recording a meeting";
  }
  if (phase === "saving") {
    return "Saving the transcript";
  }
  return null;
}

export function meetingPreview(transcript: string): { text: string; truncated: boolean } {
  const flat = transcript.replace(/\s+/g, " ").trim();
  if (flat.length <= 140) {
    return { text: flat, truncated: false };
  }
  return { text: `${flat.slice(0, 139).trimEnd()}…`, truncated: true };
}

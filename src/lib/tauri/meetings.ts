import { invoke } from "@tauri-apps/api/core";

export type Meeting = {
  id: string;
  transcript: string;
  summary: string | null;
  status: string;
  createdAt: string;
};

export function listMeetings(): Promise<Meeting[]> {
  return invoke<Meeting[]>("meeting_list");
}

export function deleteMeeting(id: string): Promise<void> {
  return invoke("meeting_delete", { id });
}

export function startMeeting(): Promise<Meeting> {
  return invoke<Meeting>("meeting_start");
}

export function appendMeeting(id: string, audioBase64: string, mime: string): Promise<void> {
  return invoke("meeting_append", { id, audioBase64, mime });
}

export function finishMeetingRecord(id: string): Promise<Meeting> {
  return invoke<Meeting>("meeting_finish_recording", { id });
}

export function finishMeeting(audioBase64: string, mime: string): Promise<Meeting> {
  return invoke<Meeting>("meeting_finish", { audioBase64, mime });
}

export function summarizeMeeting(id: string): Promise<Meeting> {
  return invoke<Meeting>("meeting_summarize", { id });
}

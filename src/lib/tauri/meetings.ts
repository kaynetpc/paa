import { invoke } from "@tauri-apps/api/core";

export type Meeting = {
  id: string;
  transcript: string;
  createdAt: string;
};

export function listMeetings(): Promise<Meeting[]> {
  return invoke<Meeting[]>("meeting_list");
}

export function deleteMeeting(id: string): Promise<void> {
  return invoke("meeting_delete", { id });
}

export function finishMeeting(audioBase64: string, mime: string): Promise<Meeting> {
  return invoke<Meeting>("meeting_finish", { audioBase64, mime });
}

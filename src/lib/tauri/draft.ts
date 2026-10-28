import { invoke } from "@tauri-apps/api/core";

export function chooseDraftPath(suggestedName: string): Promise<string | null> {
  return invoke<string | null>("draft_choose_path", { suggestedName });
}

export function saveDraft(path: string, body: string): Promise<void> {
  return invoke("draft_save", { path, body });
}

export function sendDraft(to: string, title: string, body: string): Promise<void> {
  return invoke("draft_send", { to, title, body });
}

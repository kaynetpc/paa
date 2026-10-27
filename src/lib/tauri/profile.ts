import { invoke } from "@tauri-apps/api/core";
import type { Profile, ProfileNote } from "../../types/profile";

export function getProfile(): Promise<Profile> {
  return invoke<Profile>("profile_get");
}

export function saveProfile(displayName: string, email: string, about: string): Promise<Profile> {
  return invoke<Profile>("profile_save", { displayName, email, about });
}

export function setProfileDocument(kind: string, title: string, body: string): Promise<Profile> {
  return invoke<Profile>("profile_set_document", { kind, title, body });
}

export function clearProfileDocument(kind: string): Promise<Profile> {
  return invoke<Profile>("profile_clear_document", { kind });
}

export function addProfileNote(body: string, sourceConversationId?: string): Promise<ProfileNote> {
  return invoke<ProfileNote>("profile_add_note", {
    body,
    sourceConversationId: sourceConversationId ?? null,
  });
}

export function deleteProfileNote(id: string): Promise<void> {
  return invoke("profile_delete_note", { id });
}

export type ExtractedText = {
  title: string;
  email: string;
  text: string;
};

export function extractProfileUrl(url: string): Promise<ExtractedText> {
  return invoke<ExtractedText>("profile_extract_url", { url });
}

export function extractProfileCv(fileName: string, data: string): Promise<ExtractedText> {
  return invoke<ExtractedText>("profile_extract_cv", { fileName, data });
}

export function applyProfileProposal(proposal: {
  displayName: string;
  email: string;
  about: string;
  cv: string;
}): Promise<Profile> {
  return invoke<Profile>("profile_apply_proposal", proposal);
}

export function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma === -1 ? result : result.slice(comma + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

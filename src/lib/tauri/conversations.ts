import { invoke } from "@tauri-apps/api/core";
import type { Conversation, Page } from "../../types/conversation";

export function createConversation(title?: string): Promise<Conversation> {
  return invoke<Conversation>("conversation_create", { title: title ?? null });
}

export function listConversations(
  cursor: string | null = null,
  limit: number | null = null,
): Promise<Page<Conversation>> {
  return invoke<Page<Conversation>>("conversation_list", { cursor, limit });
}

export function deleteConversation(id: string): Promise<void> {
  return invoke("conversation_delete", { id });
}

export function getConversation(id: string): Promise<Conversation> {
  return invoke<Conversation>("conversation_get", { id });
}

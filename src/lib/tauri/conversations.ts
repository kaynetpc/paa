import { invoke } from "@tauri-apps/api/core";
import type { Conversation, ModelChange, Page } from "../../types/conversation";

export function createConversation(title?: string, useProfile = true): Promise<Conversation> {
  return invoke<Conversation>("conversation_create", { title: title ?? null, useProfile });
}

export function listConversations(
  cursor: string | null = null,
  limit: number | null = null,
): Promise<Page<Conversation>> {
  return invoke<Page<Conversation>>("conversation_list", { cursor, limit });
}

export function renameConversation(id: string, title: string): Promise<Conversation> {
  return invoke<Conversation>("conversation_rename", { id, title });
}

export function deleteConversation(id: string): Promise<void> {
  return invoke("conversation_delete", { id });
}

export function getConversation(id: string): Promise<Conversation> {
  return invoke<Conversation>("conversation_get", { id });
}

export function setConversationUseProfile(id: string, useProfile: boolean): Promise<Conversation> {
  return invoke<Conversation>("conversation_set_use_profile", { id, useProfile });
}

export function touchConversation(id: string): Promise<Conversation> {
  return invoke<Conversation>("conversation_touch", { id });
}

export function setConversationModel(id: string, modelId: string): Promise<Conversation> {
  return invoke<Conversation>("conversation_set_model", { id, modelId });
}

export function setConversationProvider(
  id: string,
  providerId: string,
  modelId: string,
): Promise<Conversation> {
  return invoke<Conversation>("conversation_set_provider", { id, providerId, modelId });
}

export function listModelChanges(conversationId: string): Promise<ModelChange[]> {
  return invoke<ModelChange[]>("model_change_list", { conversationId });
}

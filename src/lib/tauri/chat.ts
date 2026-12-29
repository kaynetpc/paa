import { invoke } from "@tauri-apps/api/core";
import type { Page } from "../../types/conversation";
import type { ChatMessage } from "../../types/message";

export type ChatAccepted = {
  userMessageId: string;
  assistantMessageId: string;
};

export type ChatDelta = {
  assistantMessageId: string;
  text: string;
};

export type ChatDone = {
  assistantMessageId: string;
  promptTokens: number | null;
  completionTokens: number | null;
};

export type ChatErrorEvent = {
  assistantMessageId: string;
  code: string;
  message: string;
};

export type ChatCancelled = {
  assistantMessageId: string;
  text: string;
};

export function listMessages(
  conversationId: string,
  cursor: string | null = null,
): Promise<Page<ChatMessage>> {
  return invoke<Page<ChatMessage>>("message_list", { conversationId, cursor, limit: null });
}

export function chatSend(
  conversationId: string,
  text: string,
  captureScreen = false,
  screenSharing = false,
  screenImage: string | null = null,
): Promise<ChatAccepted> {
  return invoke<ChatAccepted>("chat_send", {
    conversationId,
    text,
    captureScreen,
    screenSharing,
    screenImage,
  });
}

export function chatCancel(conversationId: string): Promise<void> {
  return invoke("chat_cancel", { conversationId });
}

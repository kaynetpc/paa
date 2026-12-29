export type ChatMessage = {
  id: string;
  conversationId: string;
  role: "user" | "assistant";
  content: string;
  status: "complete" | "streaming" | "failed" | "cancelled";
  errorCode: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  image: string | null;
  createdAt: string;
  updatedAt: string;
};

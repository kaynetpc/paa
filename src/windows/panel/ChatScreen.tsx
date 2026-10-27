import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { errorMessage, messageError } from "../../lib/error-message";
import {
  chatCancel,
  chatSend,
  listMessages,
  type ChatDelta,
} from "../../lib/tauri/chat";
import { getConversation } from "../../lib/tauri/conversations";
import { providerLabel } from "../../lib/tauri/providers";
import type { Conversation } from "../../types/conversation";
import type { ChatMessage } from "../../types/message";
import { button, field } from "./controls";
import { MarkdownView } from "./MarkdownView";

type ChatScreenProps = {
  conversation: Conversation;
  onBack: () => void;
  onTitle: (title: string) => void;
};

export function ChatScreen({ conversation, onBack, onTitle }: ChatScreenProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const streaming = messages.some((message) => message.status === "streaming");

  useEffect(() => {
    let active = true;
    const stops: Array<() => void> = [];
    const reload = () => {
      listMessages(conversation.id)
        .then((page) => {
          if (!active) {
            return;
          }
          setMessages(page.items.slice().reverse());
          setCursor(page.nextCursor);
          setStatus("ready");
        })
        .catch(() => {
          if (active) {
            setStatus("error");
          }
        });
    };
    reload();

    void Promise.all([
      listen<ChatDelta>("chat://delta", (event) => {
        const { assistantMessageId, text } = event.payload;
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantMessageId
              ? { ...message, content: message.content + text }
              : message,
          ),
        );
      }),
      listen("chat://done", () => {
        reload();
      }),
      listen("chat://error", () => {
        reload();
      }),
      listen("chat://cancelled", () => {
        reload();
      }),
    ]).then((unlisten) => {
      if (!active) {
        unlisten.forEach((stop) => stop());
        return;
      }
      stops.push(...unlisten);
    });

    return () => {
      active = false;
      stops.forEach((stop) => stop());
    };
  }, [conversation.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  async function earlier() {
    if (!cursor) {
      return;
    }
    try {
      const page = await listMessages(conversation.id, cursor);
      setMessages((current) => [...page.items.slice().reverse(), ...current]);
      setCursor(page.nextCursor);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function sendText(text: string, clearDraft: boolean) {
    const body = text.trim();
    if (!body || streaming || pending) {
      return;
    }
    setPending(true);
    setError("");
    try {
      const accepted = await chatSend(conversation.id, body);
      const stamp = new Date().toISOString();
      if (clearDraft) {
        setDraft("");
      }
      setMessages((current) => mergeTurn(current, conversation.id, body, accepted, stamp));
      const next = await getConversation(conversation.id);
      onTitle(next.title);
    } catch (cause) {
      setError(errorMessage(cause));
      try {
        const page = await listMessages(conversation.id);
        setMessages(page.items.slice().reverse());
        setCursor(page.nextCursor);
      } catch {
        setStatus("error");
      }
    } finally {
      setPending(false);
    }
  }

  function send() {
    void sendText(draft, true);
  }

  async function stop() {
    try {
      await chatCancel(conversation.id);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3 border-b border-neutral-200 px-3 py-2">
        <button type="button" className={button.quiet} onClick={onBack}>
          Back
        </button>
        <div className="min-w-0">
          <h2 className="truncate text-sm font-medium">{conversation.title}</h2>
          {conversation.model && (
            <p className="truncate text-xs text-neutral-500">
              {providerLabel(conversation.providerId)} · {conversation.model}
            </p>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
        {status === "loading" && <p className="text-sm text-neutral-500">Loading messages…</p>}
        {status === "error" && (
          <p className="text-sm text-neutral-500">Messages are unavailable.</p>
        )}
        {status === "ready" && messages.length === 0 && (
          <p className="text-sm text-neutral-500">Send a message to start.</p>
        )}
        {status === "ready" && cursor && (
          <button type="button" className={`${button.quiet} mb-3`} onClick={() => void earlier()}>
            Earlier
          </button>
        )}
        <div className="flex flex-col gap-3">
          {messages.map((message) => (
            <MessageView
              key={message.id}
              message={message}
              onRetry={
                message.status === "failed" && !streaming && !pending
                  ? () => {
                      const text = previousUserText(messages, message.id);
                      if (text) {
                        void sendText(text, false);
                      }
                    }
                  : undefined
              }
            />
          ))}
        </div>
        <div ref={endRef} />
      </div>
      {error && <p className="px-4 text-sm text-red-700">{error}</p>}
      <form
        className="flex items-end gap-2 border-t border-neutral-200 px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <textarea
          className={`${field} min-h-16 flex-1 resize-none`}
          value={draft}
          placeholder="Message"
          disabled={streaming || pending}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {streaming ? (
          <button type="button" className={button.secondary} onClick={() => void stop()}>
            Stop
          </button>
        ) : (
          <button type="submit" className={button.primary} disabled={pending || draft.trim() === ""}>
            Send
          </button>
        )}
      </form>
    </div>
  );
}

function MessageView({ message, onRetry }: { message: ChatMessage; onRetry?: () => void }) {
  const mine = message.role === "user";
  const failed = message.status === "failed" ? messageError(message.errorCode) : "";
  return (
    <article className={mine ? "flex flex-col items-end gap-1" : "flex flex-col items-start gap-1"}>
      <p className="px-1 text-xs text-neutral-500">{mine ? "You" : "PAA"}</p>
      <div
        className={
          mine
            ? "max-w-[85%] rounded-2xl bg-neutral-900 px-3 py-2 text-sm text-white"
            : "max-w-[90%] rounded-2xl bg-neutral-100 px-3 py-2 text-sm text-neutral-900"
        }
      >
        {message.role === "assistant" && message.status !== "streaming" ? (
          <MarkdownView source={message.content} />
        ) : (
          <p className="whitespace-pre-wrap">
            {message.content || (message.status === "streaming" ? "…" : "")}
          </p>
        )}
        {message.status === "cancelled" && <p className="mt-1 text-xs text-neutral-500">Stopped</p>}
        {failed && <p className="mt-1 text-sm text-red-700">{failed}</p>}
        {onRetry && (
          <button type="button" className={`${button.secondary} mt-2`} onClick={onRetry}>
            Retry
          </button>
        )}
      </div>
    </article>
  );
}

function previousUserText(messages: ChatMessage[], assistantId: string): string | null {
  const index = messages.findIndex((message) => message.id === assistantId);
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const message = messages[cursor];
    if (message?.role === "user" && message.content.trim()) {
      return message.content;
    }
  }
  return null;
}

function mergeTurn(
  current: ChatMessage[],
  conversationId: string,
  text: string,
  accepted: { userMessageId: string; assistantMessageId: string },
  stamp: string,
): ChatMessage[] {
  const user = current.find((message) => message.id === accepted.userMessageId) ?? {
    id: accepted.userMessageId,
    conversationId,
    role: "user" as const,
    content: text,
    status: "complete" as const,
    errorCode: null,
    promptTokens: null,
    completionTokens: null,
    createdAt: stamp,
    updatedAt: stamp,
  };
  const assistant = current.find((message) => message.id === accepted.assistantMessageId) ?? {
    id: accepted.assistantMessageId,
    conversationId,
    role: "assistant" as const,
    content: "",
    status: "streaming" as const,
    errorCode: null,
    promptTokens: null,
    completionTokens: null,
    createdAt: stamp,
    updatedAt: stamp,
  };
  const rest = current.filter((message) => message.id !== user.id && message.id !== assistant.id);
  return [...rest, user, assistant];
}

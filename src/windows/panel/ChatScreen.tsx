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
import type { Conversation } from "../../types/conversation";
import type { ChatMessage } from "../../types/message";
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

  async function send() {
    const text = draft.trim();
    if (!text || streaming || pending) {
      return;
    }
    setPending(true);
    setError("");
    try {
      const accepted = await chatSend(conversation.id, text);
      const stamp = new Date().toISOString();
      setDraft("");
      setMessages((current) => mergeTurn(current, conversation.id, text, accepted, stamp));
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
      <div className="flex items-center gap-3 border-b border-neutral-200 px-4 py-2">
        <button type="button" className="text-sm text-neutral-500" onClick={onBack}>
          Back
        </button>
        <h2 className="truncate text-sm font-medium">{conversation.title}</h2>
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
          <button type="button" className="mb-3 text-sm text-neutral-500" onClick={() => void earlier()}>
            Earlier
          </button>
        )}
        <div className="flex flex-col gap-3">
          {messages.map((message) => (
            <MessageView key={message.id} message={message} />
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
          className="min-h-16 flex-1 resize-none rounded border border-neutral-300 px-2 py-1 text-sm"
          value={draft}
          placeholder="Message"
          disabled={streaming || pending}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {streaming ? (
          <button type="button" className="text-sm" onClick={() => void stop()}>
            Stop
          </button>
        ) : (
          <button type="submit" className="text-sm" disabled={pending || draft.trim() === ""}>
            Send
          </button>
        )}
      </form>
    </div>
  );
}

function MessageView({ message }: { message: ChatMessage }) {
  const failed = message.status === "failed" ? messageError(message.errorCode) : "";
  return (
    <article className="flex flex-col gap-1">
      <p className="text-xs text-neutral-500">{message.role === "user" ? "You" : "PAA"}</p>
      {message.role === "assistant" && message.status !== "streaming" ? (
        <div className="text-sm">
          <MarkdownView source={message.content} />
        </div>
      ) : (
        <p className="whitespace-pre-wrap text-sm">{message.content || (message.status === "streaming" ? "…" : "")}</p>
      )}
      {message.status === "cancelled" && <p className="text-xs text-neutral-500">Stopped</p>}
      {failed && <p className="text-sm text-red-700">{failed}</p>}
    </article>
  );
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

import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { errorMessage, messageError } from "../../lib/error-message";
import {
  chatCancel,
  chatSend,
  listMessages,
  type ChatDelta,
} from "../../lib/tauri/chat";
import {
  getConversation,
  listModelChanges,
  renameConversation,
  setConversationModel,
  setConversationProvider,
  setConversationUseProfile,
} from "../../lib/tauri/conversations";
import { addProfileNote, applyProfileProposal } from "../../lib/tauri/profile";
import { listProviderModels, providerCatalog, providerLabel, providerStatus } from "../../lib/tauri/providers";
import type { Conversation, ModelChange } from "../../types/conversation";
import type { ModelInfo, ProviderChoice } from "../../types/provider";
import type { ChatMessage } from "../../types/message";
import { IconBack, IconPencil, IconSend, IconStop } from "../icons";
import { button, field, hint } from "./controls";
import { MarkdownView } from "./MarkdownView";

type ProfileProposalCard = {
  assistantMessageId: string;
  displayName: string;
  email: string;
  about: string;
  cv: string;
};

type ChatScreenProps = {
  conversation: Conversation;
  onBack: () => void;
  onTitle: (title: string) => void;
  onModel: (model: string) => void;
  onProvider: (providerId: string, model: string) => void;
  onUseProfile: (useProfile: boolean) => void;
};

export function ChatScreen({
  conversation,
  onBack,
  onTitle,
  onModel,
  onProvider,
  onUseProfile,
}: ChatScreenProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [changes, setChanges] = useState<ModelChange[]>([]);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [providers, setProviders] = useState<ProviderChoice[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState("");
  const [savedIdeas, setSavedIdeas] = useState<Record<string, boolean>>({});
  const [proposal, setProposal] = useState<ProfileProposalCard | null>(null);
  const [proposalNotice, setProposalNotice] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(conversation.title);
  const [titleBusy, setTitleBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const skipTitleSave = useRef(false);
  const titleSave = useRef(false);
  const streaming = messages.some((message) => message.status === "streaming");

  useEffect(() => {
    let active = true;
    const stops: Array<() => void> = [];
    const reload = () => {
      Promise.all([listMessages(conversation.id), listModelChanges(conversation.id)])
        .then(([page, nextChanges]) => {
          if (!active) {
            return;
          }
          setMessages(page.items.slice().reverse());
          setChanges(nextChanges);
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
      listen<ProfileProposalCard>("profile://proposal", (event) => {
        setProposal(event.payload);
        setProposalNotice("");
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
    let active = true;
    listProviderModels(conversation.providerId)
      .then((next) => {
        if (active) {
          setModels(next);
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(errorMessage(cause));
        }
      });
    return () => {
      active = false;
    };
  }, [conversation.providerId]);

  useEffect(() => {
    let active = true;
    providerCatalog()
      .then((next) => {
        if (active) {
          setProviders(next);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, changes]);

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
      const assistantStamp = laterStamp(stamp);
      setMessages((current) =>
        mergeTurn(current, conversation.id, body, accepted, stamp, assistantStamp),
      );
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

  function beginTitleEdit() {
    setTitleDraft(conversation.title);
    setEditingTitle(true);
    setError("");
  }

  async function commitTitle() {
    if (skipTitleSave.current) {
      skipTitleSave.current = false;
      return;
    }
    if (titleSave.current) {
      return;
    }
    titleSave.current = true;
    const next = titleDraft.trim();
    if (!next) {
      setError("Enter a title.");
      setEditingTitle(false);
      titleSave.current = false;
      return;
    }
    if ([...next].length > 120) {
      setError("Use 120 characters or fewer.");
      titleSave.current = false;
      return;
    }
    if (next === conversation.title) {
      setEditingTitle(false);
      titleSave.current = false;
      return;
    }
    setTitleBusy(true);
    setError("");
    try {
      const updated = await renameConversation(conversation.id, next);
      onTitle(updated.title);
      setEditingTitle(false);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setTitleBusy(false);
      titleSave.current = false;
    }
  }

  function onTitleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      skipTitleSave.current = true;
      setEditingTitle(false);
    }
  }

  async function chooseProvider(providerId: string) {
    if (!providerId || providerId === conversation.providerId || streaming || pending || switching) {
      return;
    }
    setSwitching(true);
    setError("");
    try {
      const status = await providerStatus(providerId);
      if (!status.hasKey) {
        setError(`Save a key for ${providerLabel(providerId)} in Settings first.`);
        return;
      }
      const listed = await listProviderModels(providerId);
      const modelId =
        (status.model && listed.some((item) => item.id === status.model) && status.model) ||
        listed[0]?.id;
      if (!modelId) {
        setError(`No models are available for ${providerLabel(providerId)}.`);
        return;
      }
      const next = await setConversationProvider(conversation.id, providerId, modelId);
      onProvider(next.providerId, next.model);
      setModels(listed);
      setChanges(await listModelChanges(conversation.id));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSwitching(false);
    }
  }

  async function chooseModel(modelId: string) {
    if (!modelId || modelId === conversation.model || streaming || pending || switching) {
      return;
    }
    setSwitching(true);
    setError("");
    try {
      const next = await setConversationModel(conversation.id, modelId);
      onModel(next.model);
      setChanges(await listModelChanges(conversation.id));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSwitching(false);
    }
  }

  async function toggleProfile(next: boolean) {
    if (profileBusy || next === conversation.useProfile) {
      return;
    }
    setProfileBusy(true);
    setError("");
    try {
      const updated = await setConversationUseProfile(conversation.id, next);
      onUseProfile(updated.useProfile);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setProfileBusy(false);
    }
  }

  async function saveIdea(messageId: string, content: string) {
    setError("");
    try {
      await addProfileNote(content, conversation.id);
      setSavedIdeas((current) => ({ ...current, [messageId]: true }));
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function applyProposal() {
    if (!proposal) {
      return;
    }
    setError("");
    try {
      await applyProfileProposal(proposal);
      setProposal(null);
      setProposalNotice("Profile updated on this machine.");
    } catch (cause) {
      setError(errorMessage(cause));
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
      <div className="border-b border-neutral-200 px-3 py-2">
        <div className="flex items-center gap-1">
          <button type="button" className={button.quiet} aria-label="Back" title="Back" onClick={onBack}>
            <IconBack />
          </button>
          {editingTitle ? (
            <form
              className="min-w-0 flex-1"
              onSubmit={(event) => {
                event.preventDefault();
                void commitTitle();
              }}
            >
              <input
                className={`${field} w-full`}
                value={titleDraft}
                aria-label="Chat title"
                autoFocus
                disabled={titleBusy}
                onChange={(event) => setTitleDraft(event.target.value)}
                onBlur={() => void commitTitle()}
                onKeyDown={onTitleKey}
              />
            </form>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-1">
              <button
                type="button"
                className={button.quiet}
                aria-label="Rename chat"
                title="Rename chat"
                onClick={beginTitleEdit}
              >
                <IconPencil />
              </button>
              <h2 className="truncate text-sm font-medium">{conversation.title}</h2>
            </div>
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-start gap-x-2 gap-y-2 pl-1">
          <label className="mt-1.5 w-36 shrink-0">
            <span className="sr-only">Provider</span>
            <select
              className={`${field} w-full py-1 text-xs`}
              aria-label="Provider"
              value={conversation.providerId}
              disabled={streaming || pending || switching}
              onChange={(event) => void chooseProvider(event.target.value)}
            >
              {providers.length === 0 && (
                <option value={conversation.providerId}>{providerLabel(conversation.providerId)}</option>
              )}
              {providers.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {choice.name}
                </option>
              ))}
            </select>
          </label>
          <ModelMenu
            model={conversation.model}
            models={modelOptions(models, conversation.model)}
            disabled={streaming || pending || switching}
            onSelect={(modelId) => void chooseModel(modelId)}
          />
          <label className="mt-1.5 flex shrink-0 items-center gap-1.5 text-xs text-neutral-600">
            <input
              type="checkbox"
              className="h-3.5 w-3.5"
              checked={conversation.useProfile}
              disabled={profileBusy}
              onChange={(event) => void toggleProfile(event.target.checked)}
            />
            Use PAA profile
          </label>
        </div>
        {!conversation.useProfile && (
          <p className={`${hint} mt-1 pl-1`}>This chat leaves your profile out.</p>
        )}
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
          {threadItems(messages, changes).map((item) =>
            item.kind === "model" ? (
              <p key={item.id} className="py-1 text-center text-xs text-neutral-500">
                {item.model}
                <span className="px-1">·</span>
                {formatWhen(item.at)}
              </p>
            ) : (
              <MessageView
                key={item.message.id}
                message={item.message}
                saved={Boolean(savedIdeas[item.message.id])}
                onSave={
                  item.message.role === "user" && item.message.content
                    ? () => void saveIdea(item.message.id, item.message.content)
                    : undefined
                }
                onRetry={
                  item.message.status === "failed" && !streaming && !pending
                    ? () => {
                        const text = previousUserText(messages, item.message.id);
                        if (text) {
                          void sendText(text, false);
                        }
                      }
                    : undefined
                }
              />
            ),
          )}
        </div>
        <div ref={endRef} />
      </div>
      {error && <p className="px-4 text-sm text-red-700">{error}</p>}
      {proposal && (
        <div className="mx-4 mb-2 rounded-lg border border-neutral-200 px-3 py-2">
          <p className="text-sm font-medium">Update PAA profile?</p>
          {proposal.displayName && <p className="mt-1 text-sm">Name: {proposal.displayName}</p>}
          {proposal.email && <p className="mt-1 text-sm">Email: {proposal.email}</p>}
          {proposal.about && <p className="mt-1 whitespace-pre-wrap text-sm">About: {proposal.about}</p>}
          {proposal.cv && (
            <p className="mt-1 whitespace-pre-wrap text-sm">CV: {proposal.cv.slice(0, 180)}</p>
          )}
          <div className="mt-2 flex gap-2">
            <button type="button" className={button.primary} onClick={() => void applyProposal()}>
              Apply
            </button>
            <button type="button" className={button.quiet} onClick={() => setProposal(null)}>
              Not now
            </button>
          </div>
        </div>
      )}
      {proposalNotice && <p className={`${hint} px-4`}>{proposalNotice}</p>}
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
            <IconStop />
            Stop
          </button>
        ) : (
          <button type="submit" className={button.primary} disabled={pending || draft.trim() === ""}>
            <IconSend />
            Send
          </button>
        )}
      </form>
      <p className={`${hint} px-4 pb-3`}>
        Enter to send. Shift+Enter for a new line. Messages are sent to{" "}
        {providerLabel(conversation.providerId)} when you send them.
      </p>
    </div>
  );
}

function MessageView({
  message,
  saved,
  onSave,
  onRetry,
}: {
  message: ChatMessage;
  saved?: boolean;
  onSave?: () => void;
  onRetry?: () => void;
}) {
  const mine = message.role === "user";
  const failed = message.status === "failed" ? messageError(message.errorCode) : "";
  return (
    <article className={mine ? "flex flex-col items-end gap-1" : "flex flex-col items-start gap-1"}>
      <p className="px-1 text-xs text-neutral-500">
        {mine ? "You" : "PAA"}
        <span className="px-1">·</span>
        {formatWhen(message.createdAt)}
      </p>
      <div
        className={
          mine
            ? "max-w-[85%] rounded-2xl bg-neutral-900 px-3 py-2 text-sm text-white"
            : "max-w-[90%] rounded-2xl bg-neutral-100 px-3 py-2 text-sm text-neutral-900"
        }
      >
        {message.role === "assistant" && shownReply(message.content) ? (
          <MarkdownView source={shownReply(message.content)} />
        ) : (
          <p className="whitespace-pre-wrap">
            {shownReply(message.content) || (message.status === "streaming" ? "…" : "")}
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
      {onSave && (
        <button type="button" className={button.quiet} disabled={saved} onClick={onSave}>
          {saved ? "Saved to profile" : "Save idea"}
        </button>
      )}
    </article>
  );
}

function ModelMenu({
  model,
  models,
  disabled,
  onSelect,
}: {
  model: string;
  models: ModelInfo[];
  disabled: boolean;
  onSelect: (modelId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const needle = query.trim().toLowerCase();
  const visible = models.filter((item) => item.id.toLowerCase().includes(needle));

  useEffect(() => {
    if (!open) {
      return;
    }
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="min-w-40 flex-1">
      <button
        type="button"
        className={`${field} flex w-full items-center justify-between gap-2 py-1 text-left text-xs`}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          setQuery("");
          setOpen((current) => !current);
        }}
      >
        <span className="truncate">{modelLabel(models, model)}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="mt-1 rounded-md border border-neutral-200 bg-white">
          <input
            className={`${field} mx-2 mt-2 block w-[calc(100%-1rem)] text-xs`}
            value={query}
            placeholder="Search models"
            aria-label="Search models"
            autoFocus
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setOpen(false);
              }
            }}
          />
          <ul role="listbox" className="max-h-36 overflow-auto pb-1">
            {visible.length === 0 && (
              <li className="px-3 py-2 text-xs text-neutral-500">No matching models.</li>
            )}
            {visible.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={item.id === model}
                  className={`block w-full truncate px-3 py-1.5 text-left text-xs hover:bg-neutral-50 ${
                    item.id === model ? "font-medium" : ""
                  }`}
                  onClick={() => {
                    setOpen(false);
                    onSelect(item.id);
                  }}
                >
                  {item.displayName || item.id}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function shownReply(content: string): string {
  const at = content.indexOf("```paa-profile");
  return at === -1 ? content : content.slice(0, at).trimEnd();
}

function modelLabel(models: ModelInfo[], current: string): string {
  return models.find((model) => model.id === current)?.displayName || current || "Choose a model";
}

function modelOptions(models: ModelInfo[], current: string): ModelInfo[] {
  if (current && !models.some((model) => model.id === current)) {
    return [{ id: current }, ...models];
  }
  if (models.length === 0 && current) {
    return [{ id: current }];
  }
  return models;
}

function threadItems(messages: ChatMessage[], changes: ModelChange[]) {
  const items = [
    ...messages.map((message, index) => ({
      kind: "message" as const,
      at: message.createdAt,
      order: index,
      id: message.id,
      message,
    })),
    ...changes.map((change, index) => ({
      kind: "model" as const,
      at: change.createdAt,
      order: messages.length + index,
      id: change.id,
      model: change.model,
    })),
  ];
  items.sort((left, right) => {
    const byTime = left.at.localeCompare(right.at);
    if (byTime !== 0) {
      return byTime;
    }
    const byPlace = place(left) - place(right);
    if (byPlace !== 0) {
      return byPlace;
    }
    return left.order - right.order;
  });
  return items;
}

function place(item: { kind: string; message?: ChatMessage }): number {
  if (item.kind === "model") {
    return 2;
  }
  return item.message?.role === "user" ? 0 : 1;
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function previousUserText(messages: ChatMessage[], assistantId: string): string | null {
  const items = threadItems(messages, []);
  const index = items.findIndex(
    (item) => item.kind === "message" && item.message.id === assistantId,
  );
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const item = items[cursor];
    if (item?.kind === "message" && item.message.role === "user" && item.message.content.trim()) {
      return item.message.content;
    }
  }
  return null;
}

function laterStamp(stamp: string): string {
  const time = Date.parse(stamp);
  if (Number.isNaN(time)) {
    return stamp;
  }
  return new Date(time + 1).toISOString();
}

function mergeTurn(
  current: ChatMessage[],
  conversationId: string,
  text: string,
  accepted: { userMessageId: string; assistantMessageId: string },
  stamp: string,
  assistantStamp: string,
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
    createdAt: assistantStamp,
    updatedAt: assistantStamp,
  };
  const rest = current.filter((message) => message.id !== user.id && message.id !== assistant.id);
  return [...rest, user, assistant];
}

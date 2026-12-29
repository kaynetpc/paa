import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { errorHeadline, errorMessage, errorOffersRetry, messageError } from "../../lib/error-message";
import {
  bytesToBase64,
  canTranscribe,
  speakReply,
  stopSpeech,
  systemSpeaker,
  utteranceToSend,
} from "../../lib/speech";
import { wantsScreen } from "../../lib/screen";
import {
  captureFrame,
  isScreenSharing,
  startScreenSharing,
  stopScreenSharing,
  subscribeScreenSharing,
  type ScreenSharingPhase,
} from "../../lib/screen-session";
import { clockMs, nextCapture, rootMeanSquare, startCapture } from "../../lib/wake";
import { wakeResume, wakeSuspend } from "../../lib/tauri/wake";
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
import { chooseDraftPath, saveDraft, sendDraft } from "../../lib/tauri/draft";
import { addProfileNote, applyProfileProposal } from "../../lib/tauri/profile";
import { listProviderModels, providerCatalog, providerLabel, providerStatus } from "../../lib/tauri/providers";
import { transcribeSpeech } from "../../lib/tauri/speech";
import { openExternal } from "../../lib/tauri/shell";
import type { Conversation, ModelChange } from "../../types/conversation";
import type { ModelInfo, ProviderChoice } from "../../types/provider";
import type { ChatMessage } from "../../types/message";
import { Banner } from "../../ui/Banner";
import { Button } from "../../ui/Button";
import { ConfirmInline } from "../../ui/ConfirmInline";
import { Chip } from "../../ui/Chip";
import { Field } from "../../ui/Field";
import { IconButton } from "../../ui/IconButton";
import { Listbox } from "../../ui/Listbox";
import { Switch } from "../../ui/Switch";
import { IconLock, IconMic, IconPause, IconPencil, IconPlay, IconScreen, IconSend, IconStop } from "../icons";
import { field, hint } from "./controls";
import { ProjectControl } from "./ProjectControl";
import { MarkdownView } from "./MarkdownView";

type ProfileProposalCard = {
  assistantMessageId: string;
  displayName: string;
  email: string;
  about: string;
  cv: string;
};

type DraftCard = {
  assistantMessageId: string;
  kind: string;
  title: string;
  body: string;
  to: string;
};

type TalkSession = {
  stream: MediaStream;
  recorder: MediaRecorder;
  chunks: Blob[];
  discard: boolean;
  stopping: boolean;
  paused: boolean;
  pausedAt: number | null;
  budgetMs: number;
  mark: number;
  capTimer: number | null;
  shiftClock: (delta: number) => void;
  wake: boolean;
  generation: number;
  release: () => void;
};

type ChatScreenProps = {
  conversation: Conversation;
  onStreaming?: (streaming: boolean) => void;
  onOpenSettings?: () => void;
  onTitle: (title: string) => void;
  onModel: (model: string) => void;
  onProvider: (providerId: string, model: string) => void;
  onUseProfile: (useProfile: boolean) => void;
  onProject: (conversation: Conversation) => void;
  wakeToken?: number;
};

const CONSOLE_URL: Record<string, string> = {
  anthropic: "https://platform.claude.com/settings/keys",
};

export function ChatScreen({
  conversation,
  onStreaming,
  onOpenSettings,
  onTitle,
  onModel,
  onProvider,
  onUseProfile,
  onProject,
  wakeToken = 0,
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
  const [draftCard, setDraftCard] = useState<DraftCard | null>(null);
  const [draftConfirm, setDraftConfirm] = useState<"save" | "send" | null>(null);
  const [draftNotice, setDraftNotice] = useState("");
  const [screenAsk, setScreenAsk] = useState<string | null>(null);
  const [screenPhase, setScreenPhase] = useState<ScreenSharingPhase>("off");
  const [profileBusy, setProfileBusy] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(conversation.title);
  const [titleBusy, setTitleBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [hasKey, setHasKey] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showJump, setShowJump] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const skipTitleSave = useRef(false);
  const titleSave = useRef(false);
  const streaming = messages.some((message) => message.status === "streaming");
  const talkRef = useRef<TalkSession | null>(null);
  const talkGeneration = useRef(0);
  const discardRef = useRef(false);
  const voiceReply = useRef(false);
  const spoken = useRef("");
  const [listening, setListening] = useState(false);
  const [paused, setPaused] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [screenNotice, setScreenNotice] = useState<string | null>(null);
  const prevScreenPhase = useRef<ScreenSharingPhase>("off");

  useEffect(() => {
    onStreaming?.(streaming);
  }, [onStreaming, streaming]);

  useEffect(() => {
    return () => onStreaming?.(false);
  }, [onStreaming]);

  useEffect(() => {
    return subscribeScreenSharing((next) => {
      if (prevScreenPhase.current === "sharing" && next === "off") {
        setScreenNotice("Screen sharing stopped");
        window.setTimeout(() => setScreenNotice(null), 3000);
      }
      prevScreenPhase.current = next;
      setScreenPhase(next);
    });
  }, []);

  useEffect(() => {
    let active = true;
    providerStatus(conversation.providerId)
      .then((status) => {
        if (active) {
          setHasKey(status.hasKey);
        }
      })
      .catch(() => {
        if (active) {
          setHasKey(false);
        }
      });
    return () => {
      active = false;
    };
  }, [conversation.providerId]);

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
        if (voiceReply.current) {
          spoken.current += text;
        }
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantMessageId
              ? { ...message, content: message.content + text }
              : message,
          ),
        );
      }),
      listen("chat://done", () => {
        if (voiceReply.current) {
          const started = speakReply(
            spoken.current,
            systemSpeaker(() => setSpeaking(false)),
          );
          setSpeaking(started);
          voiceReply.current = false;
          spoken.current = "";
        }
        reload();
      }),
      listen("chat://error", () => {
        voiceReply.current = false;
        spoken.current = "";
        setSpeaking(false);
        stopSpeech(systemSpeaker());
        reload();
      }),
      listen("chat://cancelled", () => {
        voiceReply.current = false;
        spoken.current = "";
        setSpeaking(false);
        stopSpeech(systemSpeaker());
        reload();
      }),
      listen<ProfileProposalCard>("profile://proposal", (event) => {
        setProposal(event.payload);
        setProposalNotice("");
      }),
      listen<DraftCard>("draft://ready", (event) => {
        setDraftCard(event.payload);
        setDraftConfirm(null);
        setDraftNotice("");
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
    if (!stickRef.current) {
      return;
    }
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, changes]);

  useEffect(() => {
    if (!pickerOpen) {
      return;
    }
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setPickerOpen(false);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pickerOpen]);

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

  async function sendText(text: string, clearDraft: boolean, captureScreen = false) {
    const body = text.trim();
    if (!body || streaming || pending) {
      return;
    }
    const sharing = isScreenSharing();
    if (!sharing && wantsScreen(body) && !captureScreen) {
      setScreenAsk(body);
      if (clearDraft) {
        setDraft("");
      }
      return;
    }
    setPending(true);
    setError("");
    try {
      const frame = sharing ? captureFrame() : null;
      const accepted = await chatSend(conversation.id, body, captureScreen, sharing, frame);
      const stamp = new Date().toISOString();
      if (clearDraft) {
        setDraft("");
      }
      const assistantStamp = laterStamp(stamp);
      setMessages((current) =>
        mergeTurn(current, conversation.id, body, accepted, stamp, assistantStamp, frame),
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

  function silence() {
    voiceReply.current = false;
    spoken.current = "";
    setSpeaking(false);
    stopSpeech(systemSpeaker());
  }

  function send() {
    silence();
    stickRef.current = true;
    setShowJump(false);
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

  async function confirmDraft() {
    if (!draftCard || !draftConfirm) {
      return;
    }
    setError("");
    try {
      if (draftConfirm === "send") {
        await sendDraft(draftCard.to, draftCard.title, draftCard.body);
        setDraftNotice("Opened in your mail app. PAA did not send it.");
      } else {
        const path = await chooseDraftPath(draftCard.kind === "email" ? "follow-up.txt" : "update-log.md");
        if (!path) {
          return;
        }
        await saveDraft(path, draftCard.body);
        setDraftNotice("Saved on this computer.");
      }
      setDraftCard(null);
      setDraftConfirm(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function stop() {
    discardRef.current = true;
    if (talkRef.current) {
      talkRef.current.discard = true;
    }
    endTalk();
    silence();
    try {
      await chatCancel(conversation.id);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  function armCap(session: TalkSession) {
    if (session.capTimer !== null) {
      window.clearTimeout(session.capTimer);
    }
    session.capTimer = window.setTimeout(() => {
      if (talkGeneration.current === session.generation && !session.paused) {
        endTalk();
      }
    }, Math.max(session.budgetMs, 0));
  }

  function pauseTalk() {
    const session = talkRef.current;
    if (!session || session.stopping || session.paused) {
      return;
    }
    if (session.recorder.state === "recording") {
      try {
        session.recorder.pause();
      } catch {
        return;
      }
    }
    const now = clockMs();
    session.budgetMs = Math.max(0, session.budgetMs - (now - session.mark));
    session.paused = true;
    session.pausedAt = now;
    if (session.capTimer !== null) {
      window.clearTimeout(session.capTimer);
      session.capTimer = null;
    }
    setPaused(true);
  }

  function resumeTalk() {
    const session = talkRef.current;
    if (!session || session.stopping || !session.paused) {
      return;
    }
    if (session.recorder.state === "paused") {
      try {
        session.recorder.resume();
      } catch {
        return;
      }
    }
    const now = clockMs();
    if (session.pausedAt !== null) {
      session.shiftClock(now - session.pausedAt);
    }
    session.pausedAt = null;
    session.paused = false;
    session.mark = now;
    armCap(session);
    setPaused(false);
  }

  function cancelTalk() {
    discardRef.current = true;
    if (talkRef.current) {
      talkRef.current.discard = true;
    }
    setPaused(false);
    endTalk();
  }

  async function beginTalk() {
    if (listening || transcribing || streaming || pending) {
      return;
    }
    if (!canTranscribe(conversation.providerId)) {
      setError("Switch to OpenAI or Groq to use the microphone.");
      return;
    }
    silence();
    discardRef.current = false;
    setPaused(false);
    const generation = talkGeneration.current + 1;
    talkGeneration.current = generation;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (discardRef.current || talkGeneration.current !== generation) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const now = clockMs();
      const recorder = new MediaRecorder(stream);
      const session: TalkSession = {
        stream,
        recorder,
        chunks: [],
        discard: false,
        stopping: false,
        paused: false,
        pausedAt: null,
        budgetMs: 60_000,
        mark: now,
        capTimer: null,
        shiftClock: () => undefined,
        wake: false,
        generation,
        release: () => undefined,
      };
      recorder.ondataavailable = (item) => {
        if (item.data.size > 0) {
          session.chunks.push(item.data);
        }
      };
      recorder.start(250);
      talkRef.current = session;
      setListening(true);
      armCap(session);
      void wakeSuspend();
    } catch {
      setError("The microphone is not available.");
    }
  }

  async function beginAutoTalk() {
    if (listening) {
      return;
    }
    if (transcribing || streaming || pending) {
      void wakeResume();
      return;
    }
    if (!canTranscribe(conversation.providerId)) {
      setError("Switch to OpenAI or Groq to use the microphone.");
      void wakeResume();
      return;
    }
    discardRef.current = false;
    const generation = talkGeneration.current + 1;
    talkGeneration.current = generation;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (discardRef.current || talkGeneration.current !== generation) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const recorder = new MediaRecorder(stream);
      const audio = new AudioContext();
      const source = audio.createMediaStreamSource(stream);
      const analyser = audio.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const clock = { capture: startCapture(0), clocked: false };
      const now = clockMs();
      const session: TalkSession = {
        stream,
        recorder,
        chunks: [],
        discard: false,
        stopping: false,
        paused: false,
        pausedAt: null,
        budgetMs: 60_000,
        mark: now,
        capTimer: null,
        shiftClock: (delta) => {
          clock.capture.startedAt += delta;
          if (clock.capture.speechAt !== null) {
            clock.capture.speechAt += delta;
          }
          if (clock.capture.quietSince !== null) {
            clock.capture.quietSince += delta;
          }
        },
        wake: true,
        generation,
        release: () => {
          window.clearInterval(timer);
          void audio.close();
        },
      };
      const timer = window.setInterval(() => {
        if (talkGeneration.current !== generation || session.paused || session.stopping) {
          return;
        }
        const tick = clockMs();
        if (!clock.clocked) {
          clock.capture = startCapture(tick);
          clock.clocked = true;
        }
        analyser.getFloatTimeDomainData(samples);
        const next = nextCapture(clock.capture, rootMeanSquare(samples), tick);
        clock.capture = next.state;
        if (next.stop) {
          endTalk();
        }
      }, 100);
      recorder.ondataavailable = (item) => {
        if (item.data.size > 0) {
          session.chunks.push(item.data);
        }
      };
      recorder.start(250);
      talkRef.current = session;
      setListening(true);
      setPaused(false);
      armCap(session);
      void wakeSuspend();
    } catch {
      setError("The microphone is not available.");
      void wakeResume();
    }
  }

  function endTalk() {
    const session = talkRef.current;
    if (!session || session.stopping) {
      return;
    }
    session.stopping = true;
    if (session.capTimer !== null) {
      window.clearTimeout(session.capTimer);
      session.capTimer = null;
    }
    setListening(false);
    setPaused(false);
    let finished = false;
    const finish = () => {
      if (finished) {
        return;
      }
      finished = true;
      session.release();
      session.stream.getTracks().forEach((track) => track.stop());
      if (talkRef.current === session) {
        talkRef.current = null;
      }
      window.setTimeout(() => {
        if (talkGeneration.current === session.generation) {
          void wakeResume();
        }
      }, 80);
      if (session.discard || discardRef.current) {
        return;
      }
      const blob = new Blob(session.chunks, { type: session.recorder.mimeType || "audio/webm" });
      void sendUtterance(blob);
    };
    session.recorder.onstop = finish;
    if (session.recorder.state === "inactive") {
      finish();
      return;
    }
    try {
      session.recorder.stop();
    } catch {
      finish();
    }
  }

  const beginAutoTalkRef = useRef(beginAutoTalk);
  const endTalkRef = useRef(endTalk);
  useEffect(() => {
    beginAutoTalkRef.current = beginAutoTalk;
    endTalkRef.current = endTalk;
  });
  useEffect(() => {
    if (wakeToken === 0) {
      return;
    }
    void beginAutoTalkRef.current();
    return () => {
      discardRef.current = true;
      if (talkRef.current) {
        talkRef.current.discard = true;
      }
      endTalkRef.current();
    };
  }, [wakeToken]);

  async function sendUtterance(blob: Blob) {
    setTranscribing(true);
    setError("");
    try {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (bytes.length === 0 || discardRef.current) {
        return;
      }
      const text = await transcribeSpeech(
        conversation.id,
        bytesToBase64(bytes),
        blob.type || "audio/webm",
      );
      const body = utteranceToSend(text, discardRef.current);
      if (!body) {
        if (!discardRef.current) {
          setError("No speech was heard.");
        }
        return;
      }
      voiceReply.current = true;
      spoken.current = "";
      stickRef.current = true;
      setShowJump(false);
      await sendText(body, false);
    } catch (cause) {
      voiceReply.current = false;
      setError(errorMessage(cause));
    } finally {
      setTranscribing(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  const thread = threadItems(messages, changes);
  const modelName = modelLabel(models, conversation.model);
  const providerName = providerLabel(conversation.providerId);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative border-b border-neutral-200 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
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
              <IconButton label="Rename chat" onClick={beginTitleEdit}>
                <IconPencil />
              </IconButton>
              <h2 className="truncate">{conversation.title}</h2>
            </div>
          )}
          <div className="flex max-w-full items-center gap-1">
            <button
              type="button"
              className="paa-chip"
              aria-expanded={pickerOpen}
              aria-haspopup="dialog"
              disabled={streaming || pending || switching}
              onClick={() => setPickerOpen((current) => !current)}
            >
              <span className={hasKey ? "paa-dot" : "paa-dot paa-dot-off"} aria-hidden="true" />
              <span className="truncate">
                {modelName} · {providerName}
                {hasKey ? "" : " · No key"}
              </span>
            </button>
            {!conversation.useProfile && <Chip>Profile off</Chip>}
            {conversation.projectName && <Chip>{conversation.projectName}</Chip>}
          </div>
        </div>
        {pickerOpen && (
          <div
            className="paa-popover absolute inset-x-3 top-full z-30 mt-1 flex max-h-64 flex-col gap-3 overflow-y-auto overscroll-contain p-3"
            role="dialog"
            aria-label="Model and provider"
          >
            <Listbox
              label="Provider"
              value={conversation.providerId}
              options={(providers.length > 0
                ? providers
                : [{ id: conversation.providerId, name: providerName }]
              ).map((choice) => ({ id: choice.id, label: choice.name }))}
              onChange={(id) => void chooseProvider(id)}
            />
            <ModelMenu
              model={conversation.model}
              models={modelOptions(models, conversation.model)}
              disabled={streaming || pending || switching}
              onSelect={(modelId) => void chooseModel(modelId)}
            />
            <Switch
              checked={conversation.useProfile}
              disabled={profileBusy || streaming || pending}
              label="Use PAA profile"
              hint={
                conversation.useProfile
                  ? "The next message includes your profile."
                  : "This chat leaves your profile out."
              }
              onChange={(next) => void toggleProfile(next)}
            />
            <ProjectControl
              conversation={conversation}
              disabled={streaming || pending || switching}
              onChange={onProject}
            />
            {!hasKey && (
              <p className={hint}>Save a key for {providerName} in Settings first.</p>
            )}
          </div>
        )}
      </div>
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollerRef}
          className="h-full overflow-auto px-4 py-3"
          onScroll={() => {
            const node = scrollerRef.current;
            if (!node) {
              return;
            }
            const near = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
            stickRef.current = near;
            setShowJump(!near);
          }}
        >
          <div className="mx-auto flex w-full max-w-[720px] flex-col gap-3">
            {status === "loading" && <p className="text-sm text-neutral-500">Loading messages…</p>}
            {status === "error" && (
              <p className="text-sm text-neutral-500">Messages are unavailable.</p>
            )}
            {status === "ready" && messages.length === 0 && (
              <p className="text-sm text-neutral-500">Send a message to start.</p>
            )}
            {status === "ready" && cursor && (
              <Button variant="quiet" className="self-center" onClick={() => void earlier()}>
                Earlier
              </Button>
            )}
            {thread.map((item, index) =>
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
                  showMeta={senderVisible(thread, index)}
                  saved={Boolean(savedIdeas[item.message.id])}
                  copied={copiedId === item.message.id}
                  providerId={conversation.providerId}
                  onCopy={() => void copyMessage(item.message.content, item.message.id, setCopiedId)}
                  onOpenSettings={onOpenSettings}
                  onSwitchProvider={() => setPickerOpen(true)}
                  onSave={
                    item.message.role === "user" && item.message.content
                      ? () => void saveIdea(item.message.id, item.message.content)
                      : undefined
                  }
                  onRetry={
                    item.message.status === "failed" &&
                    errorOffersRetry(item.message.errorCode) &&
                    !streaming &&
                    !pending
                      ? () => {
                          stickRef.current = true;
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
            <div ref={endRef} />
          </div>
        </div>
        {showJump && !pickerOpen && (
          <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
            <Button
              variant="secondary"
              className="pointer-events-auto"
              onClick={() => {
                stickRef.current = true;
                setShowJump(false);
                endRef.current?.scrollIntoView({ block: "end" });
              }}
            >
              Jump to latest
            </Button>
          </div>
        )}
      </div>
      {error && (
        <div className="mx-auto w-full max-w-[720px] px-4">
          <Banner tone="danger">{error}</Banner>
        </div>
      )}
      {proposal && (
        <div className="mx-auto mb-2 w-full max-w-[720px] px-4">
          <div className="rounded-lg border border-neutral-200 px-3 py-2">
            <p className="text-sm font-medium">Update PAA profile?</p>
            {proposal.displayName && <p className="mt-1 text-sm">Name: {proposal.displayName}</p>}
            {proposal.email && <p className="mt-1 text-sm">Email: {proposal.email}</p>}
            {proposal.about && <p className="mt-1 whitespace-pre-wrap text-sm">About: {proposal.about}</p>}
            {proposal.cv && (
              <p className="mt-1 whitespace-pre-wrap text-sm">CV: {proposal.cv.slice(0, 180)}</p>
            )}
            <div className="mt-2 flex gap-2">
              <Button onClick={() => void applyProposal()}>Apply</Button>
              <Button variant="quiet" onClick={() => setProposal(null)}>
                Not now
              </Button>
            </div>
          </div>
        </div>
      )}
      {proposalNotice && <p className={`${hint} mx-auto w-full max-w-[720px] px-4`}>{proposalNotice}</p>}
      {draftCard && (
        <div className="mx-auto mb-2 w-full max-w-[720px] px-4">
          <div className="rounded-lg border border-neutral-200 px-3 py-2">
            <p className="text-sm font-medium">
              {draftCard.kind === "email" ? "Follow-up email" : "Update log"}
            </p>
            {draftCard.title && <p className="mt-1 text-sm">{draftCard.title}</p>}
            {draftCard.to && <p className="mt-1 text-sm">To: {draftCard.to}</p>}
            <p className="mt-1 whitespace-pre-wrap text-sm">{draftCard.body}</p>
            <div className="mt-2">
              {draftConfirm ? (
                <ConfirmInline
                  message={
                    draftConfirm === "send"
                      ? "Open this draft in your mail app? PAA does not send it."
                      : "Save this draft as a file on this computer?"
                  }
                  confirmLabel={draftConfirm === "send" ? "Open mail" : "Save"}
                  onConfirm={() => void confirmDraft()}
                  onCancel={() => setDraftConfirm(null)}
                />
              ) : (
                <div className="flex gap-2">
                  {draftCard.kind === "email" ? (
                    <Button onClick={() => setDraftConfirm("send")}>Send</Button>
                  ) : (
                    <Button onClick={() => setDraftConfirm("save")}>Save</Button>
                  )}
                  <Button
                    variant="quiet"
                    onClick={() => {
                      setDraftCard(null);
                      setDraftConfirm(null);
                    }}
                  >
                    Not now
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {draftNotice && <p className={`${hint} mx-auto w-full max-w-[720px] px-4`}>{draftNotice}</p>}
      {screenAsk && (
        <div className="mx-auto mb-2 w-full max-w-[720px] px-4">
          <div className="rounded-lg border border-neutral-200 px-3 py-2">
            <p className="text-sm font-medium">Capture the screen once?</p>
            <p className="mt-1 line-clamp-3 text-sm">{screenAsk}</p>
            <p className={`${hint} mt-1`}>
              This screenshot goes with this question only. The next message does not include it.
            </p>
            <div className="mt-2 flex gap-2">
              <Button
                onClick={() => {
                  const text = screenAsk;
                  setScreenAsk(null);
                  void sendText(text, false, true);
                }}
              >
                Capture once
              </Button>
              <Button
                variant="quiet"
                onClick={() => {
                  setDraft(screenAsk);
                  setScreenAsk(null);
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}
      <form
        className="mx-auto flex w-full max-w-[720px] items-end gap-2 border-t border-neutral-200 px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        {listening ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2" role="group" aria-label={paused ? "Paused" : "Listening"}>
            <span className={paused ? "paa-dot paa-dot-off" : "paa-dot paa-live"} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{paused ? "Paused" : "Listening"}</span>
            <Button variant="secondary" onClick={paused ? resumeTalk : pauseTalk}>
              {paused ? <IconPlay /> : <IconPause />}
              {paused ? "Resume" : "Pause"}
            </Button>
            <Button variant="quiet" onClick={cancelTalk}>
              Cancel
            </Button>
            <Button onClick={() => endTalk()}>
              <IconSend />
              Send
            </Button>
          </div>
        ) : (
          <>
            <Field
              label="Message"
              hideLabel
              multiline
              shellClassName="min-w-0 flex-1"
              className="max-h-36 min-h-16 resize-none"
              value={draft}
              placeholder="Message"
              disabled={streaming || pending}
              onChange={(event) => {
                setDraft(event.target.value);
                const box = event.currentTarget;
                box.style.height = "auto";
                box.style.height = `${Math.min(box.scrollHeight, 144)}px`;
              }}
              onKeyDown={onKeyDown}
            />
            {streaming || transcribing || speaking ? (
              <Button variant="secondary" onClick={() => void stop()}>
                <IconStop />
                Stop
              </Button>
            ) : (
              <>
                <IconButton
                  label={screenPhase === "sharing" ? "Stop sharing screen" : "Share screen"}
                  className={screenPhase === "sharing" ? "paa-talk paa-screen-active" : "paa-talk"}
                  disabled={pending}
                  onClick={() => {
                    if (screenPhase === "sharing") {
                      stopScreenSharing();
                    } else {
                      void startScreenSharing().catch(() => undefined);
                    }
                  }}
                >
                  <IconScreen />
                </IconButton>
                <IconButton
                  label="Talk"
                  className="paa-talk"
                  disabled={pending || !hasKey}
                  onClick={() => void beginTalk()}
                >
                  <IconMic />
                </IconButton>
                <Button type="submit" disabled={pending || draft.trim() === ""}>
                  <IconSend />
                  Send
                </Button>
              </>
            )}
          </>
        )}
      </form>
      <p className="paa-meta mx-auto flex w-full max-w-[720px] flex-wrap items-center gap-x-2 gap-y-1 px-4 pb-3">
        <span>
          {screenNotice
            ? screenNotice
            : listening
              ? paused
                ? "Paused. Resume continues this clip. Cancel drops it. Send transcribes it."
                : "Listening. Pause holds this clip. Cancel drops it. Send transcribes it."
              : transcribing
                ? "Transcribing…"
                : speaking
                  ? "Speaking. Stop silences PAA."
                  : screenPhase === "sharing"
                    ? "Sharing screen — a screenshot is sent with each message."
                    : "Enter to send. Shift+Enter for a new line."}
        </span>
        <span className="inline-flex items-center gap-1" title="Sent when you press Send.">
          <IconLock />
          Sent to {providerName}
        </span>
      </p>
    </div>
  );
}

function ScreenshotThumb({ base64 }: { base64: string }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <button
      type="button"
      className="mb-2 block w-full cursor-pointer overflow-hidden rounded-lg border border-white/20"
      onClick={() => setExpanded((v) => !v)}
      title={expanded ? "Collapse screenshot" : "Expand screenshot"}
    >
      <img
        src={`data:image/png;base64,${base64}`}
        alt="Screen capture"
        className={expanded ? "w-full" : "h-24 w-full object-cover object-top"}
      />
      <span className="block py-0.5 text-center text-[10px] opacity-60">
        {expanded ? "Click to collapse" : "Screenshot — click to expand"}
      </span>
    </button>
  );
}

function MessageView({
  message,
  showMeta,
  saved,
  copied,
  providerId,
  onCopy,
  onOpenSettings,
  onSwitchProvider,
  onSave,
  onRetry,
}: {
  message: ChatMessage;
  showMeta: boolean;
  saved?: boolean;
  copied?: boolean;
  providerId: string;
  onCopy: () => void;
  onOpenSettings?: () => void;
  onSwitchProvider: () => void;
  onSave?: () => void;
  onRetry?: () => void;
}) {
  const mine = message.role === "user";
  const failed = message.status === "failed" ? messageError(message.errorCode) : "";
  const consoleUrl = CONSOLE_URL[providerId];
  return (
    <article className={`paa-message ${mine ? "flex flex-col items-end gap-1" : "flex w-full flex-col items-start gap-1"}`}>
      {showMeta && (
        <p className="px-1 text-xs text-neutral-500">
          {mine ? "You" : "PAA"}
          <span className="px-1">·</span>
          {formatWhen(message.createdAt)}
        </p>
      )}
      <div
        className={
          mine
            ? "max-w-[85%] rounded-xl bg-neutral-900 px-3 py-2 text-sm text-white"
            : "w-full rounded-xl bg-neutral-100 px-3 py-2 text-sm text-neutral-900"
        }
      >
        {mine && message.image && (
          <ScreenshotThumb base64={message.image} />
        )}
        {message.role === "assistant" && shownReply(message.content) ? (
          <MarkdownView source={shownReply(message.content)} />
        ) : (
          <p className="whitespace-pre-wrap">
            {shownReply(message.content) || (message.status === "streaming" ? "…" : "")}
          </p>
        )}
        {message.status === "cancelled" && <p className="mt-1 text-xs text-neutral-500">Stopped</p>}
      </div>
      {failed && (
        <div className="w-full">
          <Banner
            tone="danger"
            title={errorHeadline(message.errorCode)}
            actions={
              <>
                {message.errorCode === "PAYMENT_REQUIRED" && consoleUrl && (
                  <Button variant="secondary" onClick={() => void openExternal(consoleUrl)}>
                    Open provider console
                  </Button>
                )}
                {(message.errorCode === "PAYMENT_REQUIRED" ||
                  message.errorCode === "VISION_UNSUPPORTED") && (
                  <Button variant="secondary" onClick={onSwitchProvider}>
                    Switch provider
                  </Button>
                )}
                {message.errorCode === "INVALID_KEY" && onOpenSettings && (
                  <Button variant="secondary" onClick={onOpenSettings}>
                    Open Settings
                  </Button>
                )}
                {onRetry && (
                  <Button variant="secondary" onClick={onRetry}>
                    Retry
                  </Button>
                )}
              </>
            }
          >
            {failed}
          </Banner>
        </div>
      )}
      <div className="paa-message-actions flex gap-1">
        {message.content && (
          <Button variant="quiet" onClick={onCopy}>
            {copied ? "Copied" : "Copy"}
          </Button>
        )}
        {onSave && (
          <Button variant="quiet" disabled={saved} onClick={onSave}>
            {saved ? "Saved" : "Save idea"}
          </Button>
        )}
      </div>
    </article>
  );
}

function senderVisible(
  items: ReturnType<typeof threadItems>,
  index: number,
): boolean {
  const item = items[index];
  if (!item || item.kind !== "message") {
    return false;
  }
  const previous = items[index - 1];
  return !previous || previous.kind !== "message" || previous.message.role !== item.message.role;
}

async function copyMessage(
  text: string,
  id: string,
  setCopiedId: (id: string | null) => void,
) {
  const body = shownReply(text);
  if (!body) {
    return;
  }
  try {
    await navigator.clipboard.writeText(body);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1500);
  } catch {
    setCopiedId(null);
  }
}

function ModelMenu({
  model,
  models,
  disabled,
  embedded = false,
  onSelect,
}: {
  model: string;
  models: ModelInfo[];
  disabled: boolean;
  embedded?: boolean;
  onSelect: (modelId: string) => void;
}) {
  const [open, setOpen] = useState(embedded);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const needle = query.trim().toLowerCase();
  const visible = models.filter((item) => item.id.toLowerCase().includes(needle));

  useEffect(() => {
    if (!open || embedded) {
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
  }, [embedded, open]);

  const list = open && (
    <div className={embedded ? "flex min-h-0 flex-col gap-2" : "mt-1 rounded-md border border-neutral-200 bg-white"}>
      <input
        className={embedded ? field : `${field} mx-2 mt-2 block w-[calc(100%-1rem)] text-xs`}
        value={query}
        placeholder="Search models"
        aria-label="Search models"
        autoFocus
        disabled={disabled}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !embedded) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }
        }}
      />
      <ul role="listbox" aria-label="Models" className="max-h-36 overflow-y-auto overscroll-contain pb-1">
        {visible.length === 0 && (
          <li className="px-3 py-2 text-xs text-neutral-500">No matching models.</li>
        )}
        {visible.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              role="option"
              aria-selected={item.id === model}
              className={`paa-option block w-full truncate rounded-md px-2 py-1.5 text-left text-xs ${
                item.id === model ? "font-medium" : ""
              }`}
              disabled={disabled}
              onClick={() => {
                if (!embedded) {
                  setOpen(false);
                }
                onSelect(item.id);
              }}
            >
              {item.displayName || item.id}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );

  if (embedded) {
    return (
      <div ref={rootRef} className="min-h-0">
        {list}
      </div>
    );
  }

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
      {list}
    </div>
  );
}

function shownReply(content: string): string {
  const profile = content.indexOf("```paa-profile");
  const draft = content.indexOf("```paa-draft");
  const cuts = [profile, draft].filter((at) => at !== -1);
  if (cuts.length === 0) return content;
  return content.slice(0, Math.min(...cuts)).trimEnd();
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
  image: string | null = null,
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
    image,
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
    image: null,
    createdAt: assistantStamp,
    updatedAt: assistantStamp,
  };
  const rest = current.filter((message) => message.id !== user.id && message.id !== assistant.id);
  return [...rest, user, assistant];
}

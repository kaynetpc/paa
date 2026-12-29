import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { applyAppearance } from "../../lib/appearance";
import { errorMessage } from "../../lib/error-message";
import { recordingLabel, type MeetingPhase } from "../../lib/meeting";
import { finishMeetingRecording, subscribeMeeting } from "../../lib/meeting-session";
import {
  screenSharingLabel,
  stopScreenSharing,
  subscribeScreenSharing,
  type ScreenSharingPhase,
} from "../../lib/screen-session";
import { listeningLabel, type WakeStatus } from "../../lib/wake";
import {
  createConversation,
  deleteConversation,
  listConversations,
} from "../../lib/tauri/conversations";
import { appStatus } from "../../lib/tauri/app";
import { providerLabel, providerStatus } from "../../lib/tauri/providers";
import { settingsGet, settingsUpdate } from "../../lib/tauri/settings";
import { wakeBegin, wakeResume, wakeSetEnabled, wakeStatus } from "../../lib/tauri/wake";
import { conversationBucket, conversationBuckets, exactTime, relativeTime } from "../../lib/relative-time";
import { hidePanel, quitApp } from "../../lib/tauri/shell";
import { defaultStoredTheme, parseStoredTheme, type StoredTheme } from "../../theme";
import type { Conversation } from "../../types/conversation";
import type { Appearance } from "../../types/settings";
import { Button } from "../../ui/Button";
import { EmptyState } from "../../ui/EmptyState";
import { Field } from "../../ui/Field";
import { IconButton } from "../../ui/IconButton";
import { Menu } from "../../ui/Menu";
import { listMeetings, deleteMeeting, summarizeMeeting, type Meeting } from "../../lib/tauri/meetings";
import { meetingPreview } from "../../lib/meeting";
import { IconBack, IconMic, IconProfile, IconSettings, IconTrash, Mark } from "../icons";
import { ChatScreen } from "./ChatScreen";
import { ConfirmAction } from "./ConfirmAction";
import { SettingsScreen } from "./SettingsScreen";
import { ProfileScreen } from "./ProfileScreen";
import { SetupScreen } from "./SetupScreen";

export function PanelWindow() {
  const [view, setView] = useState<"loading" | "setup" | "home" | "settings" | "profile" | "error">(
    "loading",
  );
  const [providerId, setProviderId] = useState("openai");
  const [hasKey, setHasKey] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [chat, setChat] = useState<Conversation | null>(null);
  const [appearance, setAppearance] = useState<Appearance>("system");
  const [newChatUseProfile, setNewChatUseProfile] = useState(true);
  const [wakeEnabled, setWakeEnabled] = useState(false);
  const [wake, setWake] = useState<WakeStatus>({
    phase: "off",
    phrase: "Hey PAA",
    pending: false,
  });
  const [wakeError, setWakeError] = useState("");
  const [meetingPhase, setMeetingPhase] = useState<MeetingPhase>("off");
  const [meetingError, setMeetingError] = useState("");
  const [screenPhase, setScreenPhase] = useState<ScreenSharingPhase>("off");
  const [wakeToken, setWakeToken] = useState(0);
  const [profileReturn, setProfileReturn] = useState<"home" | "settings">("home");
  const [themeColors, setThemeColors] = useState<StoredTheme>(defaultStoredTheme);
  const [replying, setReplying] = useState(false);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const confirmQuitRef = useRef(false);
  const colorSave = useRef<number | null>(null);
  const reportStreaming = useCallback((value: boolean) => {
    setReplying(value);
  }, []);

  useEffect(() => {
    confirmQuitRef.current = confirmQuit;
  }, [confirmQuit]);

  useEffect(() => subscribeMeeting(setMeetingPhase), []);
  useEffect(() => subscribeScreenSharing(setScreenPhase), []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      if (confirmQuitRef.current) {
        event.preventDefault();
        setConfirmQuit(false);
        return;
      }
      void hidePanel();
    }
    window.addEventListener("keydown", onKey);
    let active = true;
    settingsGet()
      .then((settings) =>
        Promise.all([appStatus(), providerStatus(settings.activeProvider)]).then(([app, provider]) => ({
          settings,
          app,
          provider,
        })),
      )
      .then(({ settings, app, provider }) => {
        if (!active) {
          return;
        }
        const colors = parseStoredTheme(settings.themeColors);
        applyAppearance(settings.appearance, colors);
        setAppearance(settings.appearance);
        setNewChatUseProfile(settings.newChatUseProfile);
        setWakeEnabled(settings.wakeEnabled);
        setThemeColors(colors);
        setProviderId(settings.activeProvider);
        setHasKey(provider.hasKey);
        setHint(provider.hint);
        setView(app.setupComplete && provider.model ? "home" : "setup");
      })
      .catch(() => {
        if (active) {
          setView("error");
        }
      });
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => {
      if (document.documentElement.dataset.appearance === "system") {
        applyAppearance("system");
      }
    };
    media.addEventListener("change", onScheme);
    return () => {
      active = false;
      window.removeEventListener("keydown", onKey);
      media.removeEventListener("change", onScheme);
    };
  }, []);

  const chatRef = useRef(chat);
  const profileRef = useRef(newChatUseProfile);
  const claiming = useRef(false);

  useEffect(() => {
    chatRef.current = chat;
    profileRef.current = newChatUseProfile;
  }, [chat, newChatUseProfile]);

  const claimWake = useCallback(async () => {
    if (claiming.current) {
      return;
    }
    claiming.current = true;
    try {
      const claimed = await wakeBegin();
      if (!claimed) {
        return;
      }
      setWake((current) => ({ ...current, phase: "hearing", pending: false }));
      if (!chatRef.current) {
        const created = await createConversation(undefined, profileRef.current);
        setChat(created);
        setView("home");
      }
      setWakeToken((value) => value + 1);
    } catch {
      await wakeResume().catch(() => undefined);
    } finally {
      claiming.current = false;
    }
  }, []);

  useEffect(() => {
    let active = true;
    const stops: Array<() => void> = [];
    void wakeStatus()
      .then((status) => {
        if (!active) {
          return;
        }
        setWake(status);
        if (status.pending) {
          void claimWake();
        }
      })
      .catch(() => undefined);
    void listen<WakeStatus>("wake://state", (event) => {
      if (!active) {
        return;
      }
      setWake(event.payload);
    }).then((stop) => stops.push(stop));
    void listen("wake://heard", () => {
      if (active) {
        void claimWake();
      }
    }).then((stop) => stops.push(stop));
    void listen("wake://failed", () => {
      if (!active) {
        return;
      }
      setWakeEnabled(false);
      setWake((current) => ({ ...current, phase: "off", pending: false }));
      setWakeError("Wake listening is not available on this computer.");
    }).then((stop) => stops.push(stop));
    return () => {
      active = false;
      stops.forEach((stop) => stop());
    };
  }, [claimWake]);

  function changeWake(enabled: boolean) {
    const previous = wakeEnabled;
    setWakeEnabled(enabled);
    setWakeError("");
    void settingsUpdate({ wakeEnabled: enabled })
      .then(() => wakeSetEnabled(enabled))
      .then((status) => setWake(status))
      .catch((cause: unknown) => {
        setWakeEnabled(previous);
        setWake((current) => ({ ...current, phase: previous ? current.phase : "off", pending: false }));
        setWakeError(errorMessage(cause));
        if (enabled) {
          void settingsUpdate({ wakeEnabled: false }).catch(() => undefined);
        }
      });
  }

  function changeAppearance(next: Appearance) {
    const previous = appearance;
    setAppearance(next);
    applyAppearance(next);
    void settingsUpdate({ appearance: next }).catch(() => {
      setAppearance(previous);
      applyAppearance(previous);
    });
  }

  function changeColors(next: StoredTheme) {
    const previous = themeColors;
    setThemeColors(next);
    applyAppearance(appearance, next);
    if (colorSave.current !== null) {
      window.clearTimeout(colorSave.current);
    }
    colorSave.current = window.setTimeout(() => {
      void settingsUpdate({ themeColors: JSON.stringify(next) }).catch(() => {
        setThemeColors(previous);
        applyAppearance(appearance, previous);
      });
    }, 200);
  }

  const screenTitle =
    view === "settings"
      ? "Settings"
      : view === "profile"
        ? "Profile"
        : view === "setup"
          ? "Setup"
          : view === "home" && chat
            ? "Chat"
            : view === "home"
              ? "Chats"
              : "PAA";
  const showBack = view === "settings" || view === "profile" || (view === "home" && chat !== null);
  const wakeLabel = listeningLabel(wake.phase, wake.phrase);
  const meetingLabel = recordingLabel(meetingPhase);
  const screenLabel = screenSharingLabel(screenPhase);

  async function stopMeeting() {
    setMeetingError("");
    try {
      await finishMeetingRecording();
    } catch (cause) {
      setMeetingError(errorMessage(cause));
    }
  }

  function goBack() {
    if (view === "profile") {
      setView(profileReturn);
      return;
    }
    if (view === "settings") {
      setView("home");
      return;
    }
    setChat(null);
  }

  function requestQuit() {
    if (replying) {
      setConfirmQuit(true);
      return;
    }
    void quitApp();
  }

  return (
    <section className="paa-shell flex h-full flex-col text-neutral-900">
      <header className="flex items-center justify-between gap-2 border-b border-neutral-200 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          {showBack && (
            <IconButton label="Back" onClick={goBack}>
              <IconBack />
            </IconButton>
          )}
          <Mark className="h-6 w-6 shrink-0" />
          <h1 className="truncate">{screenTitle}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {view === "home" && (
            <IconButton
              label="Profile"
              onClick={() => {
                setProfileReturn("home");
                setView("profile");
              }}
            >
              <IconProfile />
            </IconButton>
          )}
          {view === "home" && (
            <IconButton label="Settings" onClick={() => setView("settings")}>
              <IconSettings />
            </IconButton>
          )}
          <Menu
            label="Window"
            items={[
              { id: "hide", label: "Hide", onSelect: () => void hidePanel() },
              { id: "quit", label: "Quit", onSelect: requestQuit },
            ]}
          />
        </div>
      </header>
      {wakeLabel && (
        <div className="flex min-w-0 items-center gap-2 border-b border-neutral-200 px-3 py-1.5">
          <span className={wake.phase === "waiting" ? "paa-dot paa-live" : "paa-dot"} aria-hidden="true" />
          <p className="paa-meta min-w-0 truncate">{wakeLabel}</p>
        </div>
      )}
      {meetingLabel && (
        <div className="flex min-w-0 items-center gap-2 border-b border-neutral-200 px-3 py-1.5">
          <span className="paa-dot paa-live" aria-hidden="true" />
          <p className="paa-meta min-w-0 flex-1 truncate">{meetingLabel}</p>
          {meetingPhase === "recording" && (
            <Button variant="secondary" onClick={() => void stopMeeting()}>
              Stop
            </Button>
          )}
        </div>
      )}
      {meetingError && (
        <p className="border-b border-neutral-200 px-3 py-1.5 text-sm text-neutral-500">{meetingError}</p>
      )}
      {screenLabel && (
        <div className="flex min-w-0 items-center gap-2 border-b border-neutral-200 px-3 py-1.5">
          <span className="paa-dot paa-live" aria-hidden="true" />
          <p className="paa-meta min-w-0 flex-1 truncate">{screenLabel}</p>
          <Button variant="secondary" onClick={stopScreenSharing}>
            Stop
          </Button>
        </div>
      )}
      {confirmQuit && (
        <div className="border-b border-neutral-200 px-3 py-2">
          <ConfirmAction
            message="A reply is still coming in. Quit anyway?"
            confirmLabel="Quit"
            danger
            onConfirm={() => void quitApp()}
            onCancel={() => setConfirmQuit(false)}
          />
        </div>
      )}
      {view === "loading" && <p className="px-4 py-4 text-sm text-neutral-500">Loading…</p>}
      {view === "error" && (
        <p className="px-4 py-4 text-sm text-neutral-500">PAA is still starting.</p>
      )}
      {view === "setup" && (
        <SetupScreen
          providerId={providerId}
          hasKey={hasKey}
          hint={hint}
          onFinished={() => setView("home")}
        />
      )}
      {view === "profile" && <ProfileScreen />}
      {view === "settings" && (
        <SettingsScreen
          appearance={appearance}
          colors={themeColors}
          newChatUseProfile={newChatUseProfile}
          wakeEnabled={wakeEnabled}
          wakePhrase={wake.phrase}
          wakeError={wakeError}
          onWakeEnabled={changeWake}
          onNewChatUseProfile={setNewChatUseProfile}
          onOpenProfile={() => {
            setProfileReturn("settings");
            setView("profile");
          }}
          onAppearance={changeAppearance}
          onColors={changeColors}
          onKeyRemoved={() => {
            setHasKey(false);
            setHint(null);
            setChat(null);
            setView("setup");
          }}
        />
      )}
      {view === "home" && chat && (
        <ChatScreen
          conversation={chat}
          onStreaming={reportStreaming}
          onOpenSettings={() => setView("settings")}
          onTitle={(title) =>
            setChat((current) => (current ? { ...current, title } : current))
          }
          onModel={(model) =>
            setChat((current) => (current ? { ...current, model } : current))
          }
          onProvider={(providerId, model) =>
            setChat((current) => (current ? { ...current, providerId, model } : current))
          }
          onUseProfile={(useProfile) =>
            setChat((current) => (current ? { ...current, useProfile } : current))
          }
          onProject={setChat}
          wakeToken={wakeToken}
        />
      )}
      {view === "home" && !chat && (
        <ConversationList newChatUseProfile={newChatUseProfile} onOpen={setChat} />
      )}
    </section>
  );
}

function ConversationList({
  newChatUseProfile,
  onOpen,
}: {
  newChatUseProfile: boolean;
  onOpen: (conversation: Conversation) => void;
}) {
  const [items, setItems] = useState<Conversation[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    listConversations()
      .then((page) => {
        if (!active) {
          return;
        }
        setItems(page.items);
        setCursor(page.nextCursor);
        setStatus("ready");
      })
      .catch(() => {
        if (active) {
          setStatus("error");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  async function create() {
    try {
      const created = await createConversation(undefined, newChatUseProfile);
      onOpen(created);
    } catch {
      setStatus("error");
    }
  }

  async function remove(id: string) {
    try {
      await deleteConversation(id);
      setItems((current) => current.filter((item) => item.id !== id));
    } catch {
      setStatus("error");
    }
  }

  async function more() {
    if (!cursor) {
      return;
    }
    try {
      const page = await listConversations(cursor);
      setItems((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
    } catch {
      setStatus("error");
    }
  }

  const needle = query.trim().toLowerCase();
  const visible = needle
    ? items.filter((item) => item.title.toLowerCase().includes(needle))
    : items;
  const grouped = conversationBuckets()
    .map((bucket) => ({
      bucket,
      items: visible.filter((item) => conversationBucket(item.updatedAt, now) === bucket),
    }))
    .filter((group) => group.items.length > 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-w-0 items-center gap-2 px-3 py-3">
        <Field
          label="Filter chats"
          hideLabel
          shellClassName="min-w-0 flex-1"
          value={query}
          placeholder="Filter titles"
          onChange={(event) => setQuery(event.target.value)}
        />
        <Button className="shrink-0" onClick={() => void create()}>
          New
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2 pb-3">
        {!needle && <RecentMeetings />}
        {status === "loading" && <p className="px-2 text-sm text-neutral-500">Loading conversations…</p>}
        {status === "error" && (
          <p className="px-2 text-sm text-neutral-500">Conversations are unavailable.</p>
        )}
        {status === "ready" && items.length === 0 && (
          <EmptyState
            message="No conversations yet."
            action={<Button onClick={() => void create()}>New chat</Button>}
          />
        )}
        {status === "ready" && items.length > 0 && visible.length === 0 && (
          <p className="px-2 text-sm text-neutral-500">No titles match that filter.</p>
        )}
        {status === "ready" && visible.length > 0 && (
          <div className="flex flex-col gap-4">
            {grouped.map((group) => (
              <section key={group.bucket}>
                <p className="paa-kicker px-2 pb-1">{group.bucket}</p>
                <ul
                  className="flex flex-col"
                  onKeyDown={(event) => {
                    const id = listKeyTarget(event);
                    if (id) {
                      setPendingDelete(id);
                    }
                  }}
                >
                  {group.items.map((item) => (
                    <li key={item.id} className="paa-row relative rounded-lg px-2 py-1.5">
                      {pendingDelete === item.id ? (
                        <ConfirmAction
                          message={`Delete "${item.title}"? This cannot be undone.`}
                          confirmLabel="Delete"
                          danger
                          onConfirm={() => {
                            setPendingDelete(null);
                            void remove(item.id);
                          }}
                          onCancel={() => setPendingDelete(null)}
                        />
                      ) : (
                        <>
                          <button
                            type="button"
                            data-chat-row=""
                            data-id={item.id}
                            className="block w-full rounded-md py-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
                            onClick={() => onOpen(item)}
                          >
                            <span className="flex items-baseline justify-between gap-3">
                              <span className="min-w-0 truncate text-sm font-medium">{item.title}</span>
                              <time
                                className="paa-meta paa-row-time shrink-0"
                                dateTime={item.updatedAt}
                                title={exactTime(item.updatedAt)}
                              >
                                {relativeTime(item.updatedAt, now)}
                              </time>
                            </span>
                            <span className="paa-meta mt-0.5 block truncate pr-8">{chatMeta(item)}</span>
                          </button>
                          <div className="paa-row-actions absolute top-1.5 right-1">
                            <IconButton
                              label={`Delete ${item.title}`}
                              variant="danger"
                              onClick={() => setPendingDelete(item.id)}
                            >
                              <IconTrash />
                            </IconButton>
                          </div>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
        {status === "ready" && cursor && (
          <Button variant="quiet" className="mt-2" onClick={() => void more()}>
            More
          </Button>
        )}
      </div>
    </div>
  );
}

function RecentMeetings() {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    listMeetings().then(setMeetings).catch(() => undefined);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  if (meetings.length === 0) {
    return null;
  }

  const shown = expanded ? meetings : meetings.slice(0, 3);

  async function remove(id: string) {
    try {
      await deleteMeeting(id);
      setMeetings((current) => current.filter((m) => m.id !== id));
      if (openId === id) setOpenId(null);
      setPendingDelete(null);
    } catch {
      // best effort
    }
  }

  async function summarize(id: string) {
    setSummarizing(id);
    try {
      const updated = await summarizeMeeting(id);
      setMeetings((current) =>
        current.map((m) => (m.id === updated.id ? updated : m)),
      );
    } catch {
      // best effort
    } finally {
      setSummarizing(null);
    }
  }

  return (
    <section className="mb-3 px-1">
      <div className="flex items-center gap-2 px-1 pb-1.5">
        <IconMic />
        <p className="paa-kicker flex-1">Meetings</p>
        {meetings.length > 3 && (
          <button
            type="button"
            className="paa-meta text-xs hover:underline"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "Show less" : `All ${meetings.length}`}
          </button>
        )}
      </div>
      <ul className="flex flex-col gap-1">
        {shown.map((meeting) => {
          const preview = meetingPreview(meeting.transcript);
          const open = openId === meeting.id;
          return (
            <li key={meeting.id} className="paa-row relative rounded-lg border border-neutral-200 px-3 py-2">
              {pendingDelete === meeting.id ? (
                <ConfirmAction
                  message="Delete this transcript?"
                  confirmLabel="Delete"
                  danger
                  onConfirm={() => void remove(meeting.id)}
                  onCancel={() => setPendingDelete(null)}
                />
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <time
                      className="paa-meta text-xs"
                      dateTime={meeting.createdAt}
                      title={exactTime(meeting.createdAt)}
                    >
                      {relativeTime(meeting.createdAt, now)}
                    </time>
                    <IconButton
                      label="Delete transcript"
                      variant="danger"
                      onClick={() => setPendingDelete(meeting.id)}
                    >
                      <IconTrash />
                    </IconButton>
                  </div>
                  {meeting.summary && (
                    <div className="mt-1.5 rounded-md bg-neutral-50 px-2.5 py-2 text-xs whitespace-pre-wrap">
                      {meeting.summary}
                    </div>
                  )}
                  <p className={open ? "mt-1 whitespace-pre-wrap text-sm" : "mt-1 truncate text-sm"}>
                    {open ? meeting.transcript : preview.text}
                  </p>
                  <div className="mt-1 flex items-center gap-1">
                    {preview.truncated && (
                      <button
                        type="button"
                        className="paa-meta text-xs hover:underline"
                        onClick={() => setOpenId(open ? null : meeting.id)}
                      >
                        {open ? "Collapse" : "Expand"}
                      </button>
                    )}
                    {!meeting.summary && (
                      <button
                        type="button"
                        className="paa-meta text-xs hover:underline"
                        disabled={summarizing !== null}
                        onClick={() => void summarize(meeting.id)}
                      >
                        {summarizing === meeting.id ? "Summarizing…" : "Summarize"}
                      </button>
                    )}
                  </div>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function chatMeta(item: Conversation): string {
  const parts: string[] = [];
  if (item.model) {
    parts.push(providerLabel(item.providerId));
    parts.push(shortModel(item.model));
  }
  if (item.projectName) {
    parts.push(item.projectName);
  }
  if (!item.useProfile) {
    parts.push("Profile off");
  }
  return parts.join(" · ");
}

function shortModel(model: string): string {
  const slash = model.lastIndexOf("/");
  return slash >= 0 ? model.slice(slash + 1) : model;
}

function listKeyTarget(event: { key: string; preventDefault: () => void; currentTarget: HTMLUListElement }): string | null {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Delete") {
    return null;
  }
  const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-chat-row]")];
  const current = rows.findIndex((row) => row === document.activeElement);
  if (event.key === "Delete") {
    event.preventDefault();
    return current >= 0 ? rows[current]?.dataset.id ?? null : null;
  }
  event.preventDefault();
  const next =
    event.key === "ArrowDown"
      ? Math.min(rows.length - 1, Math.max(0, current + 1))
      : Math.max(0, current - 1);
  rows[next]?.focus();
  return null;
}

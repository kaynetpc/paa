import { useEffect, useRef, useState } from "react";
import { applyAppearance } from "../../lib/appearance";
import {
  createConversation,
  deleteConversation,
  listConversations,
} from "../../lib/tauri/conversations";
import { appStatus } from "../../lib/tauri/app";
import { providerLabel, providerStatus } from "../../lib/tauri/providers";
import { settingsGet, settingsUpdate } from "../../lib/tauri/settings";
import { exactTime, relativeTime } from "../../lib/relative-time";
import { hidePanel, quitApp } from "../../lib/tauri/shell";
import { defaultStoredTheme, parseStoredTheme, type StoredTheme } from "../../theme";
import type { Conversation } from "../../types/conversation";
import type { Appearance } from "../../types/settings";
import { IconProfile, IconSettings, IconTrash, Mark } from "../icons";
import { ChatScreen } from "./ChatScreen";
import { button } from "./controls";
import { ConfirmAction } from "./ConfirmAction";
import { SettingsScreen } from "./SettingsScreen";
import { ProfileScreen } from "./ProfileScreen";
import { SetupScreen } from "./SetupScreen";
import { ThemeBar } from "./ThemeBar";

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
  const [profileReturn, setProfileReturn] = useState<"home" | "settings">("home");
  const [themeColors, setThemeColors] = useState<StoredTheme>(defaultStoredTheme);
  const colorSave = useRef<number | null>(null);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        void hidePanel();
      }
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

  return (
    <section className="paa-shell flex h-full flex-col text-neutral-900">
      <header className="flex items-center justify-between border-b border-neutral-200 px-4 py-3">
        <div className="flex items-center gap-2">
          <Mark className="h-6 w-6" />
          <h1 className="text-sm font-medium">PAA</h1>
        </div>
        <div className="flex items-center gap-1">
          {view === "home" && (
            <button
              type="button"
              className={button.quiet}
              aria-label="Profile"
              title="Profile"
              onClick={() => {
                setProfileReturn("home");
                setView("profile");
              }}
            >
              <IconProfile />
            </button>
          )}
          {view === "home" && (
            <button
              type="button"
              className={button.quiet}
              aria-label="Settings"
              title="Settings"
              onClick={() => setView("settings")}
            >
              <IconSettings />
            </button>
          )}
          <button type="button" className={button.quiet} onClick={() => void hidePanel()}>
            Hide
          </button>
          <button type="button" className={button.quiet} onClick={() => void quitApp()}>
            Quit
          </button>
        </div>
      </header>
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
      {view === "profile" && <ProfileScreen onBack={() => setView(profileReturn)} />}
      {view === "settings" && (
        <SettingsScreen
          appearance={appearance}
          newChatUseProfile={newChatUseProfile}
          onNewChatUseProfile={setNewChatUseProfile}
          onOpenProfile={() => {
            setProfileReturn("settings");
            setView("profile");
          }}
          onAppearance={changeAppearance}
          onBack={() => setView("home")}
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
          onBack={() => setChat(null)}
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
        />
      )}
      {view === "home" && !chat && (
        <ConversationList
          appearance={appearance}
          colors={themeColors}
          newChatUseProfile={newChatUseProfile}
          onAppearance={changeAppearance}
          onColors={changeColors}
          onOpen={setChat}
        />
      )}
    </section>
  );
}

function ConversationList({
  appearance,
  colors,
  newChatUseProfile,
  onAppearance,
  onColors,
  onOpen,
}: {
  appearance: Appearance;
  colors: StoredTheme;
  newChatUseProfile: boolean;
  onAppearance: (appearance: Appearance) => void;
  onColors: (colors: StoredTheme) => void;
  onOpen: (conversation: Conversation) => void;
}) {
  const [items, setItems] = useState<Conversation[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ThemeBar
        appearance={appearance}
        colors={colors}
        onAppearance={onAppearance}
        onColors={onColors}
      />
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div>
          <h2 className="text-sm font-medium">Conversations</h2>
          {status === "ready" && !cursor && (
            <p className="text-xs text-neutral-500">
              {items.length === 0 ? "None yet" : `${items.length} ${items.length === 1 ? "chat" : "chats"}`}
            </p>
          )}
        </div>
        <button type="button" className={button.primary} onClick={() => void create()}>
          New
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-3 py-3">
        {status === "loading" && <p className="text-sm text-neutral-500">Loading conversations…</p>}
        {status === "error" && (
          <p className="text-sm text-neutral-500">Conversations are unavailable.</p>
        )}
        {status === "ready" && items.length === 0 && (
          <p className="px-2 text-sm text-neutral-500">
            No conversations yet. New starts a chat with the current provider and model.
          </p>
        )}
        {status === "ready" && items.length > 0 && (
          <ul className="flex flex-col gap-1">
            {items.map((item) => (
              <li key={item.id} className="rounded-lg px-2 py-2 hover:bg-neutral-50">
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
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="min-w-0 flex-1 rounded-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
                      onClick={() => onOpen(item)}
                    >
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="truncate text-sm font-medium">{item.title}</span>
                        <time
                          className="shrink-0 text-xs text-neutral-500"
                          dateTime={item.updatedAt}
                          title={exactTime(item.updatedAt)}
                        >
                          {relativeTime(item.updatedAt, now)}
                        </time>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-neutral-500">
                        {item.useProfile ? "Profile" : "No profile"}
                        {item.model ? ` · ${providerLabel(item.providerId)} · ${item.model}` : ""}
                      </span>
                    </button>
                    <button
                      type="button"
                      className={button.danger}
                      aria-label={`Delete ${item.title}`}
                      title="Delete"
                      onClick={() => setPendingDelete(item.id)}
                    >
                      <IconTrash />
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {status === "ready" && cursor && (
          <button type="button" className={`${button.quiet} mt-2`} onClick={() => void more()}>
            More
          </button>
        )}
      </div>
    </div>
  );
}

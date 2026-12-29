import { useEffect, useState } from "react";
import { errorMessage, messageError } from "../../lib/error-message";
import { subscribeMeeting, startMeetingRecording, finishMeetingRecording } from "../../lib/meeting-session";
import { meetingPreview, type MeetingPhase } from "../../lib/meeting";
import { exactTime, relativeTime } from "../../lib/relative-time";
import { deleteMeeting, listMeetings, summarizeMeeting, type Meeting } from "../../lib/tauri/meetings";
import { applyAppearance } from "../../lib/appearance";
import { diagnosticsInfo, storageInfo } from "../../lib/tauri/ops";
import {
  listProviderModels,
  providerCatalog,
  providerLabel,
  providerStatus,
  removeProviderKey,
  saveProviderKey,
  setProviderModel,
} from "../../lib/tauri/providers";
import { settingsGet, settingsUpdate } from "../../lib/tauri/settings";
import type { DiagnosticsInfo, StorageInfo } from "../../types/ops";
import type { ModelInfo, ProviderChoice, ProviderStatus } from "../../types/provider";
import type { Appearance, Settings } from "../../types/settings";
import type { StoredTheme } from "../../theme";
import { Banner } from "../../ui/Banner";
import { Button } from "../../ui/Button";
import { IconButton } from "../../ui/IconButton";
import { Field } from "../../ui/Field";
import { Segmented } from "../../ui/Segmented";
import { Switch } from "../../ui/Switch";
import { field, hint } from "./controls";
import { ConfirmAction } from "./ConfirmAction";
import { ClaudeKeyNote } from "./SetupScreen";
import { ThemeBar } from "./ThemeBar";
import { IconMic, IconStop, IconTrash } from "../icons";

type SettingsScreenProps = {
  appearance: Appearance;
  colors: StoredTheme;
  newChatUseProfile: boolean;
  wakeEnabled: boolean;
  wakePhrase: string;
  wakeError: string;
  onWakeEnabled: (value: boolean) => void;
  onNewChatUseProfile: (value: boolean) => void;
  onOpenProfile: () => void;
  onAppearance: (appearance: Appearance) => void;
  onColors: (colors: StoredTheme) => void;
  onKeyRemoved: () => void;
};

type Loaded = {
  settings: Settings;
  provider: ProviderStatus;
  storage: StorageInfo;
  diagnostics: DiagnosticsInfo;
};

const APPEARANCES: { id: Appearance; label: string }[] = [
  { id: "system", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

export function SettingsScreen({
  appearance,
  colors,
  newChatUseProfile,
  wakeEnabled,
  wakePhrase,
  wakeError,
  onWakeEnabled,
  onNewChatUseProfile,
  onOpenProfile,
  onAppearance,
  onColors,
  onKeyRemoved,
}: SettingsScreenProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    settingsGet()
      .then((settings) =>
        Promise.all([providerStatus(settings.activeProvider), storageInfo(), diagnosticsInfo()]).then(
          ([provider, storage, diagnostics]) => ({
            settings,
            provider,
            storage,
            diagnostics,
          }),
        ),
      )
      .then((next) => {
        if (!active) {
          return;
        }
        applyAppearance(next.settings.appearance);
        setLoaded(next);
        setStatus("ready");
        setError("");
      })
      .catch((cause: unknown) => {
        if (!active) {
          return;
        }
        setError(errorMessage(cause));
        setStatus("error");
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-auto px-4 py-4">
        {status === "loading" && <p className="text-sm text-neutral-500">Loading settings…</p>}
        {status === "error" && (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-neutral-500">{error || "Settings are unavailable."}</p>
            <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        )}
        {status === "ready" && loaded && (
          <div className="flex flex-col gap-6">
            <ProfileSettings
              enabled={newChatUseProfile}
              onEnabled={onNewChatUseProfile}
              onOpen={onOpenProfile}
            />
            <VoiceSection
              enabled={wakeEnabled}
              phrase={wakePhrase}
              error={wakeError}
              onEnabled={onWakeEnabled}
            />
            <MeetingSection providerId={loaded.settings.activeProvider} />
            <ProviderSection
              provider={loaded.provider}
              activeProviderId={loaded.settings.activeProvider}
              onProvider={(status) =>
                setLoaded({
                  ...loaded,
                  provider: status,
                  settings: status.model
                    ? {
                        ...loaded.settings,
                        activeProvider: status.providerId,
                        setupComplete: true,
                      }
                    : loaded.settings,
                })
              }
              onKeyRemoved={onKeyRemoved}
            />
            <AppearanceSection
              appearance={appearance}
              colors={colors}
              onAppearance={onAppearance}
              onColors={onColors}
            />
            <section className="paa-card flex flex-col gap-2">
              <h3 className="text-sm font-medium">Shortcut</h3>
              <p className="text-sm text-neutral-700">
                <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs">
                  {loaded.settings.shortcut}
                </span>{" "}
                opens the panel.
              </p>
            </section>
            <StorageSection storage={loaded.storage} />
            <DiagnosticsSection diagnostics={loaded.diagnostics} />
            <section className="paa-card flex flex-col gap-1">
              <h3 className="text-sm font-medium">About</h3>
              <p className="text-sm text-neutral-700">PAA {loaded.diagnostics.version}</p>
              <p className="text-sm text-neutral-500">A personal assistant on this computer.</p>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

function VoiceSection({
  enabled,
  phrase,
  error,
  onEnabled,
}: {
  enabled: boolean;
  phrase: string;
  error: string;
  onEnabled: (value: boolean) => void;
}) {
  return (
    <section className="paa-card flex flex-col gap-2">
      <h3 className="text-sm font-medium">Voice</h3>
      <Switch
        label={`Listen for ${phrase}`}
        hint="Off until you turn it on. Only the words after the phrase are sent. The phrase can be changed later."
        checked={enabled}
        onChange={onEnabled}
      />
      {error && <p className="text-sm text-neutral-500">{error}</p>}
    </section>
  );
}

function MeetingSection({ providerId }: { providerId: string }) {
  const [phase, setPhase] = useState<MeetingPhase>("off");
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  function reload() {
    listMeetings()
      .then(setMeetings)
      .catch((cause: unknown) => setError(errorMessage(cause)));
  }

  useEffect(() => {
    reload();
    return subscribeMeeting((next) => {
      setPhase(next);
      if (next === "off") {
        reload();
      }
    });
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  async function record() {
    setError("");
    setBusy(true);
    try {
      await startMeetingRecording(providerId);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    setError("");
    setBusy(true);
    try {
      await finishMeetingRecording();
      reload();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setError("");
    setBusy(true);
    try {
      await deleteMeeting(id);
      setPendingDelete(null);
      if (openId === id) {
        setOpenId(null);
      }
      reload();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function summarize(id: string) {
    setError("");
    setBusy(true);
    try {
      const updated = await summarizeMeeting(id);
      setMeetings((current) =>
        current.map((m) => (m.id === updated.id ? updated : m)),
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="paa-card flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Meetings</h3>
        {phase === "off" ? (
          <Button variant="secondary" disabled={busy} onClick={() => void record()}>
            <IconMic />
            Record
          </Button>
        ) : (
          <Button variant="secondary" disabled={busy || phase === "saving"} onClick={() => void stop()}>
            <IconStop />
            Stop
          </Button>
        )}
      </div>
      <p className={hint}>
        Recording stays off until you press Record. The transcript stays on this computer. The audio clip is not kept.
      </p>
      {phase !== "off" && (
        <div className="flex items-center gap-2">
          <span className="paa-dot paa-live" aria-hidden="true" />
          <p className="text-sm font-medium">
            {phase === "saving" ? "Saving the transcript" : "Recording a meeting"}
          </p>
        </div>
      )}
      {error && <p className="text-sm text-neutral-500">{error}</p>}
      {meetings.length === 0 && phase === "off" && <p className={hint}>No meeting notes yet.</p>}
      <ul className="flex flex-col gap-2">
        {meetings.map((meeting) => {
          const preview = meetingPreview(meeting.transcript);
          const open = openId === meeting.id;
          return (
            <li key={meeting.id} className="rounded-lg border border-neutral-200 px-3 py-2">
              {pendingDelete === meeting.id ? (
                <ConfirmAction
                  message="Delete this transcript?"
                  confirmLabel="Delete"
                  danger
                  busy={busy}
                  onConfirm={() => void remove(meeting.id)}
                  onCancel={() => setPendingDelete(null)}
                />
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <time
                      className={hint}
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
                    <div className="mt-1.5 rounded-md bg-neutral-50 px-2.5 py-2 text-sm whitespace-pre-wrap">
                      {meeting.summary}
                    </div>
                  )}
                  <p className={open ? "mt-1 whitespace-pre-wrap text-sm" : "mt-1 truncate text-sm"}>
                    {open ? meeting.transcript : preview.text}
                  </p>
                  <div className="mt-1 flex items-center gap-2">
                    {preview.truncated && (
                      <Button
                        variant="quiet"
                        onClick={() => setOpenId(open ? null : meeting.id)}
                      >
                        {open ? "Hide" : "Show"}
                      </Button>
                    )}
                    {!meeting.summary && (
                      <Button
                        variant="quiet"
                        disabled={busy}
                        onClick={() => void summarize(meeting.id)}
                      >
                        {busy ? "Summarizing…" : "Summarize"}
                      </Button>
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

function ProfileSettings({
  enabled,
  onEnabled,
  onOpen,
}: {
  enabled: boolean;
  onEnabled: (value: boolean) => void;
  onOpen: () => void;
}) {
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function change(next: boolean) {
    const previous = enabled;
    onEnabled(next);
    setNotice("");
    setError("");
    setBusy(true);
    try {
      await settingsUpdate({ newChatUseProfile: next });
      setNotice("Saved.");
    } catch (cause) {
      onEnabled(previous);
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="paa-card flex flex-col gap-2">
      <h3 className="text-sm font-medium">Profile</h3>
      <p className={hint}>Name, email, resume, CV, and saved ideas stay on this computer.</p>
      <Button variant="secondary" className="self-start" onClick={onOpen}>
        Open profile
      </Button>
      <Switch
        checked={enabled}
        disabled={busy}
        label="Use PAA profile for new chats"
        hint="New chats start with this on. You can still turn it off inside a chat."
        onChange={(next) => void change(next)}
      />
      {notice && <Banner tone="success">{notice}</Banner>}
      {error && <Banner tone="danger">{error}</Banner>}
    </section>
  );
}

function ProviderSection({
  provider,
  activeProviderId,
  onProvider,
  onKeyRemoved,
}: {
  provider: ProviderStatus;
  activeProviderId: string;
  onProvider: (provider: ProviderStatus) => void;
  onKeyRemoved: () => void;
}) {
  const [choices, setChoices] = useState<ProviderChoice[]>([]);
  const [key, setKey] = useState("");
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    let active = true;
    providerCatalog()
      .then((next) => {
        if (active) {
          setChoices(next);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!provider.hasKey) {
      return;
    }
    let active = true;
    listProviderModels(provider.providerId)
      .then(async (next) => {
        if (!active) {
          return;
        }
        setModels(next);
        if (!provider.model && next[0]) {
          onProvider(await setProviderModel(provider.providerId, next[0].id));
        }
      })
      .catch((cause: unknown) => {
        if (!active) {
          return;
        }
        setError(errorMessage(cause));
      });
    return () => {
      active = false;
    };
  }, [provider.hasKey, provider.model, provider.providerId, onProvider]);

  async function switchProvider(id: string) {
    if (id === provider.providerId || busy) {
      return;
    }
    setBusy(true);
    setError("");
    setKey("");
    setConfirmReplace(false);
    setConfirmRemove(false);
    setModels([]);
    try {
      const status = await providerStatus(id);
      if (!status.hasKey) {
        onProvider(status);
        return;
      }
      if (status.model) {
        onProvider(await setProviderModel(id, status.model));
        return;
      }
      const listed = await listProviderModels(id);
      setModels(listed);
      if (listed[0]) {
        onProvider(await setProviderModel(id, listed[0].id));
      } else {
        onProvider(status);
        setError("This provider returned no models.");
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function requestSave() {
    const next = key.trim();
    if (!next || busy) {
      return;
    }
    if (provider.hasKey) {
      setConfirmRemove(false);
      setConfirmReplace(true);
      return;
    }
    void saveKey();
  }

  async function saveKey() {
    const next = key.trim();
    if (!next || busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const saved = await saveProviderKey(provider.providerId, next);
      setKey("");
      setConfirmReplace(false);
      const listed = await listProviderModels(provider.providerId);
      setModels(listed);
      const modelId = saved.model || listed[0]?.id;
      onProvider(modelId ? await setProviderModel(provider.providerId, modelId) : saved);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function chooseModel(modelId: string) {
    setBusy(true);
    setError("");
    try {
      onProvider(await setProviderModel(provider.providerId, modelId));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function removeKey() {
    setBusy(true);
    setError("");
    try {
      await removeProviderKey(provider.providerId);
      setConfirmRemove(false);
      const settings = await settingsGet();
      if (!settings.setupComplete) {
        onKeyRemoved();
        return;
      }
      onProvider(await providerStatus(settings.activeProvider));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const modelOptions =
    provider.model && !models.some((model) => model.id === provider.model)
      ? [{ id: provider.model }, ...models]
      : models;
  const name = choices.find((choice) => choice.id === provider.providerId)?.name ?? providerLabel(provider.providerId);

  return (
    <section className="paa-card flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">AI providers</h3>
        <span className="paa-chip">{provider.hasKey ? "Connected" : "No key"}</span>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Provider
        <select
          className={field}
          value={provider.providerId}
          disabled={busy}
          onChange={(event) => void switchProvider(event.target.value)}
        >
          {choices.length === 0 && <option value={provider.providerId}>{name}</option>}
          {choices.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.name}
            </option>
          ))}
        </select>
      </label>
      {provider.hasKey && provider.hint ? (
        <p className="text-sm text-neutral-700">Saved key ending in {provider.hint}</p>
      ) : (
        <p className="text-sm text-neutral-500">No key saved for {name}.</p>
      )}
      {provider.providerId === "anthropic" && <ClaudeKeyNote />}
      {!provider.hasKey && provider.providerId !== activeProviderId && (
        <p className={hint}>
          New chats still use {providerLabel(activeProviderId)} until you save a key for {name}.
        </p>
      )}
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          requestSave();
        }}
      >
        <Field
          label="API key"
          hideLabel
          type="password"
          autoComplete="off"
          value={key}
          placeholder={provider.hasKey ? "Replace key" : "API key"}
          hint="Checked with the provider, then stored in Windows. PAA never shows the full key again."
          onChange={(event) => {
            setConfirmReplace(false);
            setKey(event.target.value);
          }}
        />
        {!confirmReplace && !confirmRemove && (
          <div className="flex gap-2">
            <Button type="submit" disabled={busy || key.trim() === ""}>
              {provider.hasKey ? "Replace key" : "Save key"}
            </Button>
            {provider.hasKey && (
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => {
                  setConfirmReplace(false);
                  setConfirmRemove(true);
                }}
              >
                Remove key
              </Button>
            )}
          </div>
        )}
      </form>
      {confirmReplace && (
        <ConfirmAction
          message={
            provider.hint
              ? `Replace the ${name} key ending in ${provider.hint}?`
              : `Replace the ${name} key?`
          }
          confirmLabel="Replace key"
          busy={busy}
          onConfirm={() => void saveKey()}
          onCancel={() => setConfirmReplace(false)}
        />
      )}
      {confirmRemove && (
        <ConfirmAction
          message={
            provider.hint
              ? `Remove the ${name} key ending in ${provider.hint}? PAA will forget it.`
              : `Remove the ${name} key? PAA will forget it.`
          }
          confirmLabel="Remove key"
          danger
          busy={busy}
          onConfirm={() => void removeKey()}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
      {provider.hasKey && modelOptions.length > 0 && (
        <label className="flex flex-col gap-1 text-sm">
          Model
          <select
            className={field}
            value={provider.model ?? ""}
            disabled={busy}
            onChange={(event) => void chooseModel(event.target.value)}
          >
            {modelOptions.map((model) => (
              <option key={model.id} value={model.id}>
                {model.displayName || model.id}
              </option>
            ))}
          </select>
          <span className={hint}>New conversations use {name} with this model.</span>
        </label>
      )}
      {error && <Banner tone="danger">{error}</Banner>}
    </section>
  );
}

function AppearanceSection({
  appearance,
  colors,
  onAppearance,
  onColors,
}: {
  appearance: Appearance;
  colors: StoredTheme;
  onAppearance: (appearance: Appearance) => void;
  onColors: (colors: StoredTheme) => void;
}) {
  return (
    <section className="paa-card flex flex-col gap-3">
      <h3 className="text-sm font-medium">Appearance</h3>
      <Segmented
        label="Appearance"
        value={appearance}
        options={APPEARANCES}
        onChange={(id) => onAppearance(id as Appearance)}
      />
      <p className={hint}>System follows Windows. Light and dark each keep their own colors.</p>
      <ThemeBar appearance={appearance} colors={colors} onColors={onColors} />
    </section>
  );
}

function StorageSection({ storage }: { storage: StorageInfo }) {
  return (
    <section className="paa-card flex flex-col gap-1">
      <h3 className="text-sm font-medium">Storage and privacy</h3>
      <p className={hint}>
        Conversations stay in a file on this computer. Keys stay in Windows Credential Manager.
        Messages go only to the provider you choose. This screen does not show message text.
      </p>
      <p className="break-all text-sm text-neutral-700">{storage.path}</p>
      <p className="text-sm text-neutral-500">
        {formatBytes(storage.bytes)} · {storage.conversationCount}{" "}
        {storage.conversationCount === 1 ? "conversation" : "conversations"}
      </p>
    </section>
  );
}

function DiagnosticsSection({ diagnostics }: { diagnostics: DiagnosticsInfo }) {
  return (
    <section className="paa-card flex flex-col gap-1">
      <h3 className="text-sm font-medium">Diagnostics</h3>
      <p className="text-sm text-neutral-700">Version {diagnostics.version}</p>
      <p className="text-sm text-neutral-700">Database migration {diagnostics.migrationVersion}</p>
      {diagnostics.logDirectory ? (
        <p className="break-all text-sm text-neutral-700">{diagnostics.logDirectory}</p>
      ) : (
        <p className="text-sm text-neutral-500">Log directory is not ready.</p>
      )}
      {diagnostics.recentErrors.length === 0 ? (
        <p className="text-sm text-neutral-500">No recent errors.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {diagnostics.recentErrors.map((code, index) => (
            <li key={`${code}-${index}`} className="text-sm text-neutral-700">
              {messageError(code)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

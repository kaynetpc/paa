import { useEffect, useState } from "react";
import { applyAppearance } from "../../lib/appearance";
import { errorMessage, messageError } from "../../lib/error-message";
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
import { IconBack } from "../icons";
import { button, field, hint } from "./controls";
import { ConfirmAction } from "./ConfirmAction";
import { ClaudeKeyNote } from "./SetupScreen";

type SettingsScreenProps = {
  appearance: Appearance;
  newChatUseProfile: boolean;
  onNewChatUseProfile: (value: boolean) => void;
  onOpenProfile: () => void;
  onAppearance: (appearance: Appearance) => void;
  onBack: () => void;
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
  newChatUseProfile,
  onNewChatUseProfile,
  onOpenProfile,
  onAppearance,
  onBack,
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
      <div className="flex items-center gap-3 border-b border-neutral-200 px-3 py-2">
        <button type="button" className={button.quiet} aria-label="Back" title="Back" onClick={onBack}>
          <IconBack />
        </button>
        <h2 className="text-sm font-medium">Settings</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-4 py-4">
        {status === "loading" && <p className="text-sm text-neutral-500">Loading settings…</p>}
        {status === "error" && (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-neutral-500">{error || "Settings are unavailable."}</p>
            <button type="button" className={button.secondary} onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </div>
        )}
        {status === "ready" && loaded && (
          <div className="flex flex-col gap-6">
            <ProfileSettings
              enabled={newChatUseProfile}
              onEnabled={onNewChatUseProfile}
              onOpen={onOpenProfile}
            />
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
            <AppearanceSection appearance={appearance} onAppearance={onAppearance} />
            <section className="flex flex-col gap-2">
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
            <section className="flex flex-col gap-1">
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
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Profile</h3>
      <p className={hint}>Name, email, resume, CV, and saved ideas stay on this computer.</p>
      <button type="button" className={`${button.secondary} self-start`} onClick={onOpen}>
        Open profile
      </button>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="h-4 w-4"
          checked={enabled}
          disabled={busy}
          onChange={(event) => void change(event.target.checked)}
        />
        Use PAA profile for new chats
      </label>
      <p className={hint}>New chats start with this on. You can still turn it off inside a chat.</p>
      {notice && (
        <p role="status" className="text-sm text-success">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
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
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Provider</h3>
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
        <input
          className={field}
          type="password"
          autoComplete="off"
          value={key}
          placeholder={provider.hasKey ? "Replace key" : "API key"}
          onChange={(event) => {
            setConfirmReplace(false);
            setKey(event.target.value);
          }}
        />
        <p className={hint}>
          Checked with the provider, then stored in Windows. PAA never shows the full key again.
        </p>
        {!confirmReplace && !confirmRemove && (
          <div className="flex gap-2">
            <button type="submit" className={button.primary} disabled={busy || key.trim() === ""}>
              {provider.hasKey ? "Replace key" : "Save key"}
            </button>
            {provider.hasKey && (
              <button
                type="button"
                className={button.danger}
                disabled={busy}
                onClick={() => {
                  setConfirmReplace(false);
                  setConfirmRemove(true);
                }}
              >
                Remove key
              </button>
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
      {error && <p className="text-sm text-red-700">{error}</p>}
    </section>
  );
}

function AppearanceSection({
  appearance,
  onAppearance,
}: {
  appearance: Appearance;
  onAppearance: (appearance: Appearance) => void;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Theme</h3>
      <p className={hint}>Light, dark, or match this computer. Change colors from the home page.</p>
      <div className="flex gap-2">
        {APPEARANCES.map((item) => (
          <button
            key={item.id}
            type="button"
            className={appearance === item.id ? button.primary : button.secondary}
            onClick={() => onAppearance(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </section>
  );
}

function StorageSection({ storage }: { storage: StorageInfo }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-sm font-medium">Storage</h3>
      <p className={hint}>Conversations stay in this file on this computer.</p>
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
    <section className="flex flex-col gap-1">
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

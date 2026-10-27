import { useEffect, useState } from "react";
import { errorMessage } from "../../lib/error-message";
import {
  listProviderModels,
  providerCatalog,
  providerLabel,
  providerStatus,
  removeProviderKey,
  saveProviderKey,
  setProviderModel,
} from "../../lib/tauri/providers";
import type { ModelInfo, ProviderChoice } from "../../types/provider";
import { button, field } from "./controls";

type SetupScreenProps = {
  providerId: string;
  hasKey: boolean;
  hint: string | null;
  onFinished: () => void;
};

export function SetupScreen({ providerId, hasKey, hint, onFinished }: SetupScreenProps) {
  const [choices, setChoices] = useState<ProviderChoice[]>([]);
  const [selectedId, setSelectedId] = useState(providerId);
  const [key, setKey] = useState("");
  const [configured, setConfigured] = useState(hasKey);
  const [shownHint, setShownHint] = useState(hint);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    providerCatalog()
      .then((next) => {
        if (active) {
          setChoices(next);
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
  }, []);

  useEffect(() => {
    let active = true;
    providerStatus(selectedId)
      .then(async (status) => {
        if (!active) {
          return;
        }
        setConfigured(status.hasKey);
        setShownHint(status.hint);
        if (!status.hasKey) {
          setModels([]);
          setSelected("");
          return;
        }
        const next = await listProviderModels(selectedId);
        if (!active) {
          return;
        }
        setModels(next);
        setSelected(status.model || next[0]?.id || "");
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(errorMessage(cause));
        }
      });
    return () => {
      active = false;
    };
  }, [selectedId]);

  async function testKey() {
    setBusy(true);
    setError("");
    try {
      const saved = await saveProviderKey(selectedId, key);
      setKey("");
      setShownHint(saved.hint);
      setConfigured(true);
      const next = await listProviderModels(selectedId);
      setModels(next);
      setSelected(saved.model || next[0]?.id || "");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    if (!selected) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await setProviderModel(selectedId, selected);
      onFinished();
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await removeProviderKey(selectedId);
      setConfigured(false);
      setShownHint(null);
      setModels([]);
      setSelected("");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const name = choices.find((choice) => choice.id === selectedId)?.name ?? providerLabel(selectedId);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-4 py-4">
      <div>
        <h2 className="text-sm font-medium">Set up {name}</h2>
        <p className="mt-1 text-sm text-neutral-500">
          Your key is checked, then stored in Windows. PAA keeps only the last four characters.
          Each provider keeps its own key.
        </p>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Provider
        <select
          className={field}
          value={selectedId}
          disabled={busy}
          onChange={(event) => {
            setError("");
            setKey("");
            setSelectedId(event.target.value);
          }}
        >
          {choices.length === 0 && <option value={selectedId}>{name}</option>}
          {choices.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.name}
            </option>
          ))}
        </select>
      </label>
      {configured && shownHint && (
        <p className="text-sm text-neutral-700">Saved key ending in {shownHint}</p>
      )}
      {!configured && (
        <label className="flex flex-col gap-1 text-sm">
          API key
          <input
            type="password"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={key}
            className={field}
            onChange={(event) => setKey(event.target.value)}
          />
        </label>
      )}
      {models.length > 0 && (
        <label className="flex flex-col gap-1 text-sm">
          Model
          <select
            className={field}
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
          >
            {models.map((model) => (
              <option key={model.id} value={model.id}>
                {model.id}
              </option>
            ))}
          </select>
          <span className="text-xs text-neutral-500">New conversations use this provider and model.</span>
        </label>
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-3">
        {!configured && (
          <button
            type="button"
            className={button.primary}
            disabled={busy || key.trim().length === 0}
            onClick={() => void testKey()}
          >
            Test
          </button>
        )}
        {models.length > 0 && (
          <button type="button" className={button.primary} disabled={busy || !selected} onClick={() => void finish()}>
            Finish
          </button>
        )}
        {configured && (
          <button type="button" className={button.quiet} disabled={busy} onClick={() => void remove()}>
            Remove key
          </button>
        )}
      </div>
    </div>
  );
}

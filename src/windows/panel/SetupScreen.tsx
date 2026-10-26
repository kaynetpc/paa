import { useEffect, useState } from "react";
import { errorMessage } from "../../lib/error-message";
import {
  listProviderModels,
  removeProviderKey,
  saveProviderKey,
  setProviderModel,
} from "../../lib/tauri/providers";
import type { ModelInfo } from "../../types/provider";

type SetupScreenProps = {
  hasKey: boolean;
  hint: string | null;
  onFinished: () => void;
};

export function SetupScreen({ hasKey, hint, onFinished }: SetupScreenProps) {
  const [key, setKey] = useState("");
  const [configured, setConfigured] = useState(hasKey);
  const [shownHint, setShownHint] = useState(hint);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!configured) {
      return;
    }
    let active = true;
    listProviderModels()
      .then((next) => {
        if (!active) {
          return;
        }
        setModels(next);
        setSelected((current) => current || next[0]?.id || "");
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(errorMessage(cause));
        }
      });
    return () => {
      active = false;
    };
  }, [configured]);

  async function testKey() {
    setBusy(true);
    setError("");
    try {
      const saved = await saveProviderKey(key);
      setKey("");
      setShownHint(saved.hint);
      setConfigured(true);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function loadModels() {
    setBusy(true);
    setError("");
    try {
      const next = await listProviderModels();
      setModels(next);
      setSelected(next[0]?.id ?? "");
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
      await setProviderModel(selected);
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
      await removeProviderKey();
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

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-4 py-4">
      <div>
        <h2 className="text-sm font-medium">Set up OpenAI</h2>
        <p className="mt-1 text-sm text-neutral-500">
          Your key is checked, then stored in Windows. PAA keeps only the last four characters.
        </p>
      </div>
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
            className="rounded border border-neutral-300 px-2 py-1"
            onChange={(event) => setKey(event.target.value)}
          />
        </label>
      )}
      {models.length > 0 && (
        <label className="flex flex-col gap-1 text-sm">
          Model
          <select
            className="rounded border border-neutral-300 px-2 py-1"
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
          >
            {models.map((model) => (
              <option key={model.id} value={model.id}>
                {model.id}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-3">
        {!configured && (
          <button
            type="button"
            className="text-sm"
            disabled={busy || key.trim().length === 0}
            onClick={() => void testKey()}
          >
            Test
          </button>
        )}
        {configured && models.length === 0 && (
          <button type="button" className="text-sm" disabled={busy} onClick={() => void loadModels()}>
            Load models
          </button>
        )}
        {models.length > 0 && (
          <button type="button" className="text-sm" disabled={busy || !selected} onClick={() => void finish()}>
            Finish
          </button>
        )}
        {configured && (
          <button type="button" className="text-sm text-neutral-500" disabled={busy} onClick={() => void remove()}>
            Remove key
          </button>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { appStatus } from "../../lib/tauri/app";
import type { AppStatus } from "../../types/app";

export function BubbleWindow() {
  const [status, setStatus] = useState<AppStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    appStatus()
      .then((value) => {
        if (!cancelled) {
          setStatus(value);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStatus(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="grid h-full place-items-center p-6">
      <div className="text-center">
        <h1 className="text-lg font-medium">PAA</h1>
        <p className="mt-1 text-sm text-neutral-500">Bubble</p>
        {status ? (
          <p className="mt-4 text-xs text-neutral-400">v{status.version}</p>
        ) : null}
      </div>
    </section>
  );
}

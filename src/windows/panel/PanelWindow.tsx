import { useEffect } from "react";
import { hidePanel, quitApp } from "../../lib/tauri/shell";

export function PanelWindow() {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        void hidePanel();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <section className="flex h-full flex-col bg-white text-neutral-900">
      <header className="flex items-center justify-between border-b border-neutral-200 px-4 py-3">
        <h1 className="text-sm font-medium">PAA</h1>
        <button
          type="button"
          className="text-sm text-neutral-500"
          onClick={() => void quitApp()}
        >
          Quit
        </button>
      </header>
      <div className="grid flex-1 place-items-center">
        <p className="text-sm text-neutral-500">Panel</p>
      </div>
    </section>
  );
}

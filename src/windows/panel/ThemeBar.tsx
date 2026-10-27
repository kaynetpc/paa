import { useState } from "react";
import type { Appearance } from "../../types/settings";
import {
  EDITABLE_COLORS,
  paaTheme,
  themeMode,
  type PaaPalette,
  type StoredTheme,
} from "../../theme";
import { button, hint } from "./controls";

const MODES: { id: Appearance; label: string }[] = [
  { id: "system", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

type ThemeBarProps = {
  appearance: Appearance;
  colors: StoredTheme;
  onAppearance: (appearance: Appearance) => void;
  onColors: (colors: StoredTheme) => void;
};

export function ThemeBar({ appearance, colors, onAppearance, onColors }: ThemeBarProps) {
  const [open, setOpen] = useState(false);
  const mode = themeMode(appearance);
  const base = mode === "dark" ? paaTheme.dark : paaTheme.light;
  const custom = colors[mode] ?? {};

  function setColor(key: keyof PaaPalette, value: string) {
    onColors({
      ...colors,
      id: colors.id,
      [mode]: { ...custom, [key]: value },
    });
  }

  return (
    <div className="flex flex-col gap-3 border-b border-neutral-200 px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-1">
          {MODES.map((item) => (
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
        <button type="button" className={button.quiet} onClick={() => setOpen((current) => !current)}>
          {open ? "Close" : "Colors"}
        </button>
      </div>
      {open && (
        <div className="flex flex-col gap-2">
          <p className={hint}>Editing {mode} colors. Saved on this computer.</p>
          {EDITABLE_COLORS.map((item) => {
            const value = custom[item.key] ?? base[item.key];
            return (
              <label key={item.key} className="flex items-center justify-between gap-3 text-sm">
                {item.label}
                <input
                  type="color"
                  aria-label={item.label}
                  className="h-7 w-10 cursor-pointer rounded border border-neutral-300 bg-transparent"
                  value={value}
                  onChange={(event) => setColor(item.key, event.target.value)}
                />
              </label>
            );
          })}
          <button
            type="button"
            className={`${button.secondary} self-start`}
            onClick={() => onColors({ id: "paa" })}
          >
            Reset colors
          </button>
        </div>
      )}
    </div>
  );
}

import { useState } from "react";
import type { Appearance } from "../../types/settings";
import {
  EDITABLE_COLORS,
  paaTheme,
  themeMode,
  type PaaPalette,
  type StoredTheme,
} from "../../theme";
import { Button } from "../../ui/Button";
import { hint } from "./controls";

type ThemeBarProps = {
  appearance: Appearance;
  colors: StoredTheme;
  onColors: (colors: StoredTheme) => void;
};

export function ThemeBar({ appearance, colors, onColors }: ThemeBarProps) {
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
    <div className="flex flex-col gap-2">
      <Button variant="quiet" className="self-start" onClick={() => setOpen((current) => !current)}>
        {open ? "Close colors" : "Customize colors"}
      </Button>
      {open && (
        <div className="flex flex-col gap-2">
          <p className={hint}>Editing {mode} colors. Light and dark are stored separately on this computer.</p>
          {EDITABLE_COLORS.map((item) => {
            const value = custom[item.key] ?? base[item.key];
            return (
              <label key={item.key} className="flex items-center justify-between gap-3 text-sm">
                {item.label}
                <input
                  type="color"
                  aria-label={item.label}
                  className="h-8 w-10 cursor-pointer rounded border border-neutral-300 bg-transparent"
                  value={value}
                  onChange={(event) => setColor(item.key, event.target.value)}
                />
              </label>
            );
          })}
          <Button variant="secondary" className="self-start" onClick={() => onColors({ id: "paa" })}>
            Reset colors
          </Button>
        </div>
      )}
    </div>
  );
}

import { defaultStoredTheme, resolvePalette, themeMode, type PaaPalette, type StoredTheme } from "../theme";
import type { Appearance } from "../types/settings";

const VARIABLES: Record<keyof PaaPalette, string> = {
  background: "--paa-background",
  surface: "--paa-surface",
  surfaceSecondary: "--paa-surface-secondary",
  text: "--paa-text",
  textSecondary: "--paa-text-secondary",
  border: "--paa-border",
  primary: "--paa-primary",
  primaryHover: "--paa-primary-hover",
  primaryPressed: "--paa-primary-pressed",
  primaryText: "--paa-primary-text",
  focusRing: "--paa-focus-ring",
  success: "--paa-success",
  warning: "--paa-warning",
  danger: "--paa-danger",
};

let remembered: StoredTheme = defaultStoredTheme();

export function applyAppearance(appearance: Appearance, colors?: StoredTheme) {
  if (colors) {
    remembered = colors;
  }
  document.documentElement.dataset.appearance = appearance;
  const mode = themeMode(appearance);
  document.documentElement.classList.toggle("dark", mode === "dark");
  const palette = resolvePalette(mode, remembered);
  const root = document.documentElement;
  (Object.keys(VARIABLES) as (keyof PaaPalette)[]).forEach((key) => {
    root.style.setProperty(VARIABLES[key], palette[key]);
  });
}

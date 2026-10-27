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
  const semantic: Record<string, string> = {
    "--paa-bg-app": palette.background,
    "--paa-bg-surface": palette.surface,
    "--paa-bg-raised": palette.surfaceSecondary,
    "--paa-bg-selected": mode === "dark" ? "#1D2A4A" : "#EAF1FF",
    "--paa-border-subtle": mode === "dark" ? "#2E3338" : "#E9ECEF",
    "--paa-border-default": palette.border,
    "--paa-text-primary": palette.text,
    "--paa-text-secondary": palette.textSecondary,
    "--paa-text-disabled": mode === "dark" ? "#9AA3AB" : "#5C656D",
    "--paa-accent": palette.primary,
    "--paa-accent-hover": palette.primaryHover,
    "--paa-accent-pressed": palette.primaryPressed,
    "--paa-on-accent": palette.primaryText,
    "--paa-focus-ring": palette.focusRing,
    "--paa-success": palette.success,
    "--paa-warning": palette.warning,
    "--paa-danger": palette.danger,
    "--paa-info": palette.primary,
  };
  for (const [name, value] of Object.entries(semantic)) {
    root.style.setProperty(name, value);
  }
}

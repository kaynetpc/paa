import { paaTheme, type PaaPalette } from "../theme";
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

export function applyAppearance(appearance: Appearance) {
  document.documentElement.dataset.appearance = appearance;
  const dark =
    appearance === "dark" ||
    (appearance === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  const palette = dark ? paaTheme.dark : paaTheme.light;
  const root = document.documentElement;
  (Object.keys(VARIABLES) as (keyof PaaPalette)[]).forEach((key) => {
    root.style.setProperty(VARIABLES[key], palette[key]);
  });
}

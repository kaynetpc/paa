import type { Appearance } from "../types/settings";

export function applyAppearance(appearance: Appearance) {
  document.documentElement.dataset.appearance = appearance;
  const dark =
    appearance === "dark" ||
    (appearance === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

/// <reference types="vitest/globals" />
import { paaTheme, resolvePalette } from "./theme";

function channel(value: number): number {
  const scaled = value / 255;
  return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const red = channel((value >> 16) & 255);
  const green = channel((value >> 8) & 255);
  const blue = channel(value & 255);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(foreground: string, background: string): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

test("default text and controls meet WCAG AA", () => {
  const pairs: [string, string, number][] = [
    [paaTheme.light.primaryText, paaTheme.light.primary, 4.5],
    [paaTheme.light.primaryText, paaTheme.light.primaryHover, 4.5],
    [paaTheme.light.primaryText, paaTheme.light.primaryPressed, 4.5],
    [paaTheme.light.text, paaTheme.light.background, 4.5],
    [paaTheme.light.text, paaTheme.light.surface, 4.5],
    [paaTheme.light.textSecondary, paaTheme.light.background, 4.5],
    [paaTheme.light.primary, paaTheme.light.background, 3],
    [paaTheme.light.border, paaTheme.light.surface, 3],
    [paaTheme.light.focusRing, paaTheme.light.surface, 3],
    ["#5C656D", paaTheme.light.surfaceSecondary, 4.5],
    [paaTheme.dark.primaryText, paaTheme.dark.primary, 4.5],
    [paaTheme.dark.primaryText, paaTheme.dark.primaryHover, 4.5],
    [paaTheme.dark.primaryText, paaTheme.dark.primaryPressed, 4.5],
    [paaTheme.dark.text, paaTheme.dark.background, 4.5],
    [paaTheme.dark.text, paaTheme.dark.surface, 4.5],
    [paaTheme.dark.textSecondary, paaTheme.dark.background, 4.5],
    [paaTheme.dark.primary, paaTheme.dark.background, 3],
    [paaTheme.dark.border, paaTheme.dark.surface, 3],
    [paaTheme.dark.focusRing, paaTheme.dark.background, 3],
    ["#9AA3AB", paaTheme.dark.surfaceSecondary, 4.5],
  ];
  for (const [foreground, background, minimum] of pairs) {
    expect(contrast(foreground, background)).toBeGreaterThanOrEqual(minimum);
  }
});

test("a saved button color still replaces the accent", () => {
  const palette = resolvePalette("light", { id: "paa", light: { primary: "#112233" } });
  expect(palette.primary).toBe("#112233");
  expect(palette.primaryHover).toBe("#112233");
  expect(palette.primaryPressed).toBe("#112233");
  expect(palette.text).toBe(paaTheme.light.text);
});

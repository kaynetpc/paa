export const paaTheme = {
  light: {
    background: "#F8F9FA",
    surface: "#FFFFFF",
    surfaceSecondary: "#F1F3F5",
    text: "#212529",
    textSecondary: "#495057",
    border: "#7A828A",

    primary: "#2E68F5",
    primaryHover: "#2456D6",
    primaryPressed: "#1E4CC4",
    primaryText: "#FFFFFF",

    focusRing: "#0D6EFD",
    success: "#146C43",
    warning: "#8A5700",
    danger: "#B02A37",
  },

  dark: {
    background: "#17191C",
    surface: "#222529",
    surfaceSecondary: "#2B2F33",
    text: "#F8F9FA",
    textSecondary: "#ADB5BD",
    border: "#6C757D",

    primary: "#6C9BFF",
    primaryHover: "#8CB0FF",
    primaryPressed: "#5688F0",
    primaryText: "#0B1020",

    focusRing: "#86B7FE",
    success: "#75B798",
    warning: "#FFDA6A",
    danger: "#EA868F",
  },
} as const;

export type PaaPalette = {
  -readonly [Key in keyof (typeof paaTheme)["light"]]: string;
};

/** Built-in palette. Later theme choices can use another id. */
export const DEFAULT_THEME_ID = "paa";

export const EDITABLE_COLORS: { key: keyof PaaPalette; label: string }[] = [
  { key: "background", label: "Background" },
  { key: "surface", label: "Surface" },
  { key: "text", label: "Text" },
  { key: "textSecondary", label: "Muted text" },
  { key: "border", label: "Border" },
  { key: "primary", label: "Button" },
  { key: "primaryText", label: "Button text" },
  { key: "danger", label: "Danger" },
];

const COLOR_KEYS = new Set<string>(EDITABLE_COLORS.map((item) => item.key).concat([
  "primaryHover",
  "primaryPressed",
  "focusRing",
  "success",
  "warning",
]));

const HEX = /^#[0-9A-Fa-f]{6}$/;
const THEME_ID = /^[a-z0-9-]{1,32}$/;

export type ThemeModeColors = Partial<Record<keyof PaaPalette, string>>;

export type StoredTheme = {
  id: string;
  light?: ThemeModeColors;
  dark?: ThemeModeColors;
};

export function defaultStoredTheme(): StoredTheme {
  return { id: DEFAULT_THEME_ID };
}

export function parseStoredTheme(raw: string | null | undefined): StoredTheme {
  if (!raw) {
    return defaultStoredTheme();
  }
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== "object") {
      return defaultStoredTheme();
    }
    const record = value as Record<string, unknown>;
    const id = typeof record.id === "string" && THEME_ID.test(record.id) ? record.id : DEFAULT_THEME_ID;
    return {
      id,
      light: pickColors(record.light),
      dark: pickColors(record.dark),
    };
  } catch {
    return defaultStoredTheme();
  }
}

export function themeMode(appearance: "system" | "light" | "dark"): "light" | "dark" {
  if (appearance === "dark") {
    return "dark";
  }
  if (appearance === "light") {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function resolvePalette(mode: "light" | "dark", stored: StoredTheme): PaaPalette {
  const base = mode === "dark" ? paaTheme.dark : paaTheme.light;
  const custom = stored[mode];
  const next: PaaPalette = { ...base, ...custom };
  if (custom?.primary && !custom.primaryHover) {
    next.primaryHover = custom.primary;
  }
  if (custom?.primary && !custom.primaryPressed) {
    next.primaryPressed = custom.primary;
  }
  return next;
}

function pickColors(value: unknown): ThemeModeColors | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const colors: ThemeModeColors = {};
  for (const [key, color] of Object.entries(value)) {
    if (COLOR_KEYS.has(key) && typeof color === "string" && HEX.test(color)) {
      colors[key as keyof PaaPalette] = color;
    }
  }
  return Object.keys(colors).length > 0 ? colors : undefined;
}

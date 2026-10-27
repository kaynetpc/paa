export const paaTheme = {
  light: {
    background: "#F8F9FA",
    surface: "#FFFFFF",
    surfaceSecondary: "#F1F3F5",
    text: "#212529",
    textSecondary: "#495057",
    border: "#DEE2E6",

    primary: "#343A40",
    primaryHover: "#212529",
    primaryPressed: "#495057",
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
    border: "#3A3F44",

    primary: "#E9ECEF",
    primaryHover: "#FFFFFF",
    primaryPressed: "#CED4DA",
    primaryText: "#212529",

    focusRing: "#86B7FE",
    success: "#75B798",
    warning: "#FFDA6A",
    danger: "#EA868F",
  },
} as const;

export type PaaPalette = (typeof paaTheme)["light"];

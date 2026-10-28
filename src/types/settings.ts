export type Appearance = "system" | "light" | "dark";

export type Settings = {
  setupComplete: boolean;
  appearance: Appearance;
  shortcut: string;
  activeProvider: string;
  bubbleX: number | null;
  bubbleY: number | null;
  panelWidth: number | null;
  panelHeight: number | null;
  themeColors: string;
  newChatUseProfile: boolean;
  wakeEnabled: boolean;
};

export type SettingsPatch = {
  appearance?: Appearance;
  themeColors?: string;
  newChatUseProfile?: boolean;
  wakeEnabled?: boolean;
};

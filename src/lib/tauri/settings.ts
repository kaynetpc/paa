import { invoke } from "@tauri-apps/api/core";
import type { Settings, SettingsPatch } from "../../types/settings";

export function settingsGet(): Promise<Settings> {
  return invoke<Settings>("settings_get");
}

export function settingsUpdate(patch: SettingsPatch): Promise<Settings> {
  return invoke<Settings>("settings_update", { patch });
}

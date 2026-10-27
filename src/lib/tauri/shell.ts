import { invoke } from "@tauri-apps/api/core";

export function openPanel(): Promise<void> {
  return invoke("shell_open_panel");
}

export function hidePanel(): Promise<void> {
  return invoke("shell_hide_panel");
}

export function quitApp(): Promise<void> {
  return invoke("shell_quit");
}

export function openExternal(url: string): Promise<void> {
  return invoke("shell_open_external", { url });
}

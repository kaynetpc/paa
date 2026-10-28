import { invoke } from "@tauri-apps/api/core";
import type { WakeStatus } from "../wake";

export function wakeStatus(): Promise<WakeStatus> {
  return invoke<WakeStatus>("wake_status");
}

export function wakeSetEnabled(enabled: boolean): Promise<WakeStatus> {
  return invoke<WakeStatus>("wake_set_enabled", { enabled });
}

export function wakeBegin(): Promise<boolean> {
  return invoke<boolean>("wake_begin");
}

export function wakeSuspend(): Promise<void> {
  return invoke("wake_suspend");
}

export function wakeResume(): Promise<void> {
  return invoke("wake_resume");
}

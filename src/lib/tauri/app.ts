import { invoke } from "@tauri-apps/api/core";
import type { AppStatus } from "../../types/app";

export function appStatus(): Promise<AppStatus> {
  return invoke<AppStatus>("app_status");
}

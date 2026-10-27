import { invoke } from "@tauri-apps/api/core";
import type { DiagnosticsInfo, StorageInfo } from "../../types/ops";

export function storageInfo(): Promise<StorageInfo> {
  return invoke<StorageInfo>("storage_info");
}

export function diagnosticsInfo(): Promise<DiagnosticsInfo> {
  return invoke<DiagnosticsInfo>("diagnostics_info");
}

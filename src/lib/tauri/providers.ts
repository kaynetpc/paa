import { invoke } from "@tauri-apps/api/core";
import type { ModelInfo, ProviderStatus } from "../../types/provider";

const OPENAI = "openai";

export function providerStatus(): Promise<ProviderStatus> {
  return invoke<ProviderStatus>("provider_status", { providerId: OPENAI });
}

export function saveProviderKey(key: string): Promise<ProviderStatus> {
  return invoke<ProviderStatus>("provider_save_key", { providerId: OPENAI, key });
}

export function removeProviderKey(): Promise<ProviderStatus> {
  return invoke<ProviderStatus>("provider_remove_key", { providerId: OPENAI });
}

export function setProviderModel(modelId: string): Promise<ProviderStatus> {
  return invoke<ProviderStatus>("provider_set_model", { providerId: OPENAI, modelId });
}

export function listProviderModels(): Promise<ModelInfo[]> {
  return invoke<ModelInfo[]>("provider_list_models", { providerId: OPENAI });
}

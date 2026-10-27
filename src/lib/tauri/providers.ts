import { invoke } from "@tauri-apps/api/core";
import type { ModelInfo, ProviderChoice, ProviderStatus } from "../../types/provider";

const NAMES: Record<string, string> = {
  openai: "OpenAI",
  openrouter: "OpenRouter",
  groq: "Groq",
  gemini: "Gemini",
  anthropic: "Anthropic (Claude)",
};

export function providerLabel(id: string): string {
  return NAMES[id] ?? id;
}

export function providerCatalog(): Promise<ProviderChoice[]> {
  return invoke<ProviderChoice[]>("provider_catalog");
}

export function providerStatus(providerId: string): Promise<ProviderStatus> {
  return invoke<ProviderStatus>("provider_status", { providerId });
}

export function saveProviderKey(providerId: string, key: string): Promise<ProviderStatus> {
  return invoke<ProviderStatus>("provider_save_key", { providerId, key });
}

export function removeProviderKey(providerId: string): Promise<ProviderStatus> {
  return invoke<ProviderStatus>("provider_remove_key", { providerId });
}

export function setProviderModel(providerId: string, modelId: string): Promise<ProviderStatus> {
  return invoke<ProviderStatus>("provider_set_model", { providerId, modelId });
}

export function listProviderModels(providerId: string): Promise<ModelInfo[]> {
  return invoke<ModelInfo[]>("provider_list_models", { providerId });
}

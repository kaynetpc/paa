export type ProviderChoice = {
  id: string;
  name: string;
};

export type ProviderStatus = {
  providerId: string;
  hasKey: boolean;
  hint: string | null;
  model: string | null;
};

export type ModelInfo = {
  id: string;
  displayName?: string | null;
};

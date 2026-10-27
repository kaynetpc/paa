export type Conversation = {
  id: string;
  title: string;
  providerId: string;
  model: string;
  createdAt: string;
  updatedAt: string;
  useProfile: boolean;
  projectId: string | null;
  projectName: string | null;
};

export type ModelChange = {
  id: string;
  conversationId: string;
  model: string;
  createdAt: string;
};

export type Page<T> = {
  items: T[];
  nextCursor: string | null;
};

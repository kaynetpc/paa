export type StorageInfo = {
  path: string;
  bytes: number;
  conversationCount: number;
};

export type DiagnosticsInfo = {
  version: string;
  migrationVersion: number;
  logDirectory: string;
  recentErrors: string[];
};

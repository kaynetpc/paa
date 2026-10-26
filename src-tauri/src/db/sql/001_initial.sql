CREATE TABLE settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE providers (
  id            TEXT PRIMARY KEY,
  display_name  TEXT NOT NULL,
  default_model TEXT,
  key_hint      TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE conversations (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL,
  provider_id  TEXT NOT NULL,
  model        TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE messages (
  id                  TEXT PRIMARY KEY,
  conversation_id     TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role                TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content             TEXT NOT NULL,
  status              TEXT NOT NULL CHECK (status IN ('complete', 'streaming', 'failed', 'cancelled')),
  error_code          TEXT,
  prompt_tokens       INTEGER,
  completion_tokens   INTEGER,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

CREATE INDEX idx_messages_conversation_created
  ON messages (conversation_id, created_at);

CREATE INDEX idx_conversations_updated
  ON conversations (updated_at DESC);

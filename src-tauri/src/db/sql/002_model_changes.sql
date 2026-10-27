CREATE TABLE model_changes (
  id               TEXT PRIMARY KEY,
  conversation_id  TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  model            TEXT NOT NULL,
  created_at       TEXT NOT NULL
);

CREATE INDEX idx_model_changes_conversation_created
  ON model_changes (conversation_id, created_at);

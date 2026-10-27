ALTER TABLE conversations ADD COLUMN use_profile INTEGER NOT NULL DEFAULT 1;

CREATE TABLE profile (
  id            INTEGER PRIMARY KEY CHECK (id = 1),
  display_name  TEXT NOT NULL DEFAULT '',
  email         TEXT NOT NULL DEFAULT '',
  about         TEXT NOT NULL DEFAULT '',
  updated_at    TEXT NOT NULL
);

INSERT INTO profile (id, display_name, email, about, updated_at)
VALUES (1, '', '', '', '1970-01-01T00:00:00.000Z');

CREATE TABLE profile_documents (
  kind        TEXT PRIMARY KEY CHECK (kind IN ('resume', 'cv', 'portfolio')),
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE profile_notes (
  id                       TEXT PRIMARY KEY,
  body                     TEXT NOT NULL,
  source_conversation_id   TEXT,
  created_at               TEXT NOT NULL
);

CREATE INDEX idx_profile_notes_created
  ON profile_notes (created_at DESC, id DESC);

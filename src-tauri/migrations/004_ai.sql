CREATE TABLE ai_settings (
    singleton INTEGER PRIMARY KEY CHECK (singleton=1),
    payload_json TEXT NOT NULL
);
CREATE TABLE ai_conversations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
);
PRAGMA user_version=4;

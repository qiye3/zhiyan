CREATE TABLE image_assets (
    id TEXT PRIMARY KEY,
    mime TEXT NOT NULL,
    data BLOB NOT NULL
);
PRAGMA user_version = 3;

CREATE TABLE IF NOT EXISTS workspace_state (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
  epoch INTEGER NOT NULL CHECK(epoch >= 0),
  initialized INTEGER NOT NULL CHECK(initialized IN (0,1)),
  settings_json TEXT NOT NULL CHECK(json_valid(settings_json))
);
INSERT OR IGNORE INTO workspace_state VALUES (1,0,0,'{}');
CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES nodes(id) DEFERRABLE INITIALLY DEFERRED,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body_md TEXT NOT NULL,
  status TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
  deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1))
);
CREATE INDEX IF NOT EXISTS nodes_parent_idx ON nodes(parent_id);
CREATE INDEX IF NOT EXISTS nodes_type_idx ON nodes(type);
CREATE INDEX IF NOT EXISTS nodes_title_idx ON nodes(title);
CREATE TABLE IF NOT EXISTS node_revisions (
  node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
  PRIMARY KEY(node_id, ordinal)
);
PRAGMA user_version=1;

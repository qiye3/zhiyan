ALTER TABLE nodes ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0);
CREATE TABLE node_types (
  id TEXT PRIMARY KEY,
  definition_json TEXT NOT NULL CHECK(json_valid(definition_json))
);
INSERT INTO node_types SELECT DISTINCT type, '{}' FROM nodes;
INSERT OR IGNORE INTO node_types VALUES
 ('module','{}'),('industry','{}'),('chain','{}'),('theme','{}'),('company','{}'),
 ('article','{}'),('note','{}'),('source','{}'),('comparison','{}'),('technology','{}');
CREATE TABLE templates (
  id TEXT PRIMARY KEY,
  node_type TEXT NOT NULL REFERENCES node_types(id),
  title TEXT NOT NULL,
  body_md TEXT NOT NULL,
  defaults_json TEXT NOT NULL CHECK(json_valid(defaults_json))
);
CREATE TABLE property_definitions (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  description TEXT NOT NULL,
  value_type TEXT NOT NULL CHECK(value_type IN ('text','number','date','boolean'))
);
CREATE TABLE node_properties (
  node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  property_id TEXT NOT NULL REFERENCES property_definitions(id),
  value_json TEXT NOT NULL CHECK(json_valid(value_json)),
  PRIMARY KEY(node_id,property_id)
);
CREATE TABLE securities (
  exchange TEXT NOT NULL CHECK(exchange IN ('SSE','SZSE','BSE')),
  code TEXT NOT NULL CHECK(length(code)=6 AND code NOT GLOB '*[^0-9]*'),
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  company_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  board TEXT NOT NULL,
  source_json TEXT NOT NULL CHECK(json_valid(source_json)),
  PRIMARY KEY(exchange,code,valid_from),
  CHECK(valid_to IS NULL OR valid_to >= valid_from)
);
CREATE UNIQUE INDEX securities_current_idx ON securities(exchange,code) WHERE valid_to IS NULL;
CREATE INDEX securities_company_idx ON securities(company_id);
CREATE TABLE industry_categories (
  scheme TEXT NOT NULL,
  scheme_version TEXT NOT NULL,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  parent_code TEXT,
  PRIMARY KEY(scheme,scheme_version,code),
  FOREIGN KEY(scheme,scheme_version,parent_code) REFERENCES industry_categories(scheme,scheme_version,code) DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE industry_memberships (
  company_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  scheme TEXT NOT NULL,
  scheme_version TEXT NOT NULL,
  industry_code TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  source TEXT NOT NULL,
  PRIMARY KEY(company_id,scheme,scheme_version,industry_code,valid_from),
  FOREIGN KEY(scheme,scheme_version,industry_code) REFERENCES industry_categories(scheme,scheme_version,code),
  CHECK(valid_to IS NULL OR valid_to >= valid_from)
);
CREATE TABLE relation_types (id TEXT PRIMARY KEY, title TEXT NOT NULL);
INSERT INTO relation_types VALUES ('related','知识关联');
CREATE TABLE node_relations (
  source_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  relation_type TEXT NOT NULL REFERENCES relation_types(id),
  PRIMARY KEY(source_id,target_id,relation_type)
);
CREATE INDEX relations_target_idx ON node_relations(target_id);
CREATE TABLE tags (name TEXT PRIMARY KEY);
CREATE TABLE node_tags (
  node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  tag TEXT NOT NULL REFERENCES tags(name),
  PRIMARY KEY(node_id,tag)
);
CREATE TABLE saved_views (
  node_id TEXT PRIMARY KEY REFERENCES nodes(id) ON DELETE CASCADE,
  config_json TEXT NOT NULL CHECK(json_valid(config_json))
);
CREATE TABLE import_batches (
  id TEXT PRIMARY KEY,
  format TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  workspace_epoch INTEGER NOT NULL,
  summary_json TEXT NOT NULL CHECK(json_valid(summary_json))
);
PRAGMA user_version=2;

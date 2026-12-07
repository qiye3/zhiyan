#[path = "incremental.rs"]
mod incremental;

use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::path::Path;

#[derive(Serialize, Debug)]
pub struct LoadedWorkspace {
    pub epoch: u64,
    pub state: Option<Value>,
}

type Result<T> = std::result::Result<T, String>;
fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

pub fn open(path: &Path) -> Result<Connection> {
    let database = Connection::open(path).map_err(err)?;
    let version = schema_version(&database)?;
    if version > 4 {
        return Err("数据库版本高于当前应用，请使用更新版本。".into());
    }
    if (1..4).contains(&version) {
        crate::backup::check(&database)?;
        let directory = path
            .parent()
            .ok_or("数据库目录无效")?
            .join("upgrade-backups");
        crate::backup::create(&database, &directory, "before-schema-4-")?;
    }
    initialize(&database)?;
    Ok(database)
}

fn schema_version(database: &Connection) -> Result<i64> {
    database
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(err)
}

fn initialize(database: &Connection) -> Result<()> {
    let version = schema_version(database)?;
    if version > 4 {
        return Err("数据库版本高于当前应用，请使用更新版本。".into());
    }
    database
        .busy_timeout(std::time::Duration::from_secs(5))
        .map_err(err)?;
    database
        .execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;")
        .map_err(err)?;
    if version == 4 {
        return Ok(());
    }
    let transaction = database.unchecked_transaction().map_err(err)?;
    if version < 2 {
        if version == 0 {
            transaction
                .execute_batch(include_str!("../migrations/001_initial.sql"))
                .map_err(err)?;
        }
        transaction
            .execute_batch(include_str!("../migrations/002_incremental.sql"))
            .map_err(err)?;
        if let Some(state) = load(&transaction)?.state {
            crate::validation::validate(&state)?;
            crate::projection::properties(&transaction, &state)?;
            for (identifier, node) in state["nodes"].as_object().ok_or("节点无效")? {
                crate::projection::node(&transaction, identifier, node)?;
            }
        }
    }
    if version < 3 {
        transaction.execute_batch(include_str!("../migrations/003_images.sql")).map_err(err)?;
    }
    transaction.execute_batch(include_str!("../migrations/004_ai.sql")).map_err(err)?;
    crate::backup::check(&transaction)?;
    transaction.commit().map_err(err)
}

pub fn load(database: &Connection) -> Result<LoadedWorkspace> {
    load_filtered(database, None, true)
}

pub fn load_overview(database: &Connection) -> Result<LoadedWorkspace> {
    load_filtered(database, None, false)
}

pub fn read_history(database: &Connection, identifier: &str) -> Result<Value> {
    let mut statement = database.prepare("SELECT snapshot_json FROM node_revisions WHERE node_id=?1 ORDER BY ordinal").map_err(err)?;
    let rows = statement.query_map([identifier], |row| row.get::<_, String>(0)).map_err(err)?;
    let history: Result<Vec<Value>> = rows.map(|row| serde_json::from_str(&row.map_err(err)?).map_err(err)).collect();
    Ok(json!(history?))
}

fn load_filtered(database: &Connection, identifier: Option<&str>, include_history: bool) -> Result<LoadedWorkspace> {
    let (epoch, initialized, settings): (u64, bool, String) = database
        .query_row(
            "SELECT epoch,initialized,settings_json FROM workspace_state WHERE singleton=1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .map_err(err)?;
    if !initialized {
        return Ok(LoadedWorkspace { epoch, state: None });
    }
    let mut state: Value = serde_json::from_str(&settings).map_err(err)?;
    let mut nodes = Map::new();
    let filter = if identifier.is_some() {
        "id=?1"
    } else {
        "?1 IS NULL"
    };
    let sql = format!("SELECT id,parent_id,type,title,body_md,status,payload_json,deleted FROM nodes WHERE {filter} ORDER BY rowid");
    let mut node_statement = database.prepare(&sql).map_err(err)?;
    let rows = node_statement
        .query_map([identifier], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, String>(6)?,
                row.get::<_, bool>(7)?,
            ))
        })
        .map_err(err)?;
    let mut revision_statement = if include_history {
        Some(database.prepare("SELECT snapshot_json FROM node_revisions WHERE node_id=?1 ORDER BY ordinal").map_err(err)?)
    } else { None };
    let mut history_counts = Map::new();
    if !include_history {
        let history_filter = if identifier.is_some() { "node_id=?1" } else { "?1 IS NULL" };
        let history_sql = format!("SELECT node_id,COUNT(*) FROM node_revisions WHERE {history_filter} GROUP BY node_id");
        let mut counts = database.prepare(&history_sql).map_err(err)?;
        let rows = counts.query_map([identifier], |row| Ok((row.get::<_, String>(0)?, row.get::<_, u64>(1)?))).map_err(err)?;
        for row in rows {
            let (identifier, count) = row.map_err(err)?;
            history_counts.insert(identifier, json!(count));
        }
    }
    for row in rows {
        let (id, parent, kind, title, body, status, payload, deleted) = row.map_err(err)?;
        let mut node: Value = serde_json::from_str(&payload).map_err(err)?;
        if !node.is_object() {
            return Err("知识节点记录损坏".into());
        }
        node["id"] = json!(id);
        node["parent"] = json!(parent);
        node["type"] = json!(kind);
        node["title"] = json!(title);
        node["body"] = json!(body);
        node["status"] = json!(status);
        node["deleted"] = json!(deleted);
        let mut history = Vec::new();
        if let Some(statement) = revision_statement.as_mut() {
            let rows = statement.query_map([&id], |row| row.get::<_, String>(0)).map_err(err)?;
            for row in rows {
                history.push(serde_json::from_str::<Value>(&row.map_err(err)?).map_err(err)?);
            }
        } else {
            let count = history_counts.get(&id).cloned().unwrap_or_else(|| json!(0));
            let had_content = if node["body"].as_str().unwrap().trim().is_empty() && count.as_u64().unwrap() > 0 {
                database.query_row("SELECT EXISTS(SELECT 1 FROM node_revisions WHERE node_id=?1 AND length(json_extract(snapshot_json,'$.body'))>0)", [&id], |row| row.get::<_, bool>(0)).map_err(err)?
            } else { false };
            node["historyTotal"] = count;
            node["hasContentHistory"] = json!(had_content);
        }
        node["history"] = json!(history);
        nodes.insert(id, node);
    }
    if !state.is_object() {
        return Err("知识库设置损坏".into());
    }
    state["format"] = json!("zhiyan-prototype-v1");
    state["nodes"] = Value::Object(nodes);
    Ok(LoadedWorkspace {
        epoch,
        state: Some(state),
    })
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ReadQuery {
    History { id: String },
    Node {
        id: String,
    },
    Children {
        parent: String,
        offset: u32,
        limit: u32,
    },
    Companies {
        offset: u32,
        limit: u32,
    },
    Relations {
        id: String,
    },
    CompanyPage {
        offset: u32,
        limit: u32,
        query: String,
        industry: Option<String>,
        context: Option<String>,
        status: Option<String>,
    },
}

pub fn read(database: &Connection, query: ReadQuery) -> Result<Value> {
    match query {
        ReadQuery::History { id } => read_history(database, &id),
        ReadQuery::CompanyPage {
            offset,
            limit,
            query,
            industry,
            context,
            status,
        } => company_page(
            database,
            offset,
            limit,
            &query,
            industry.as_deref(),
            context.as_deref(),
            status.as_deref(),
        ),
        ReadQuery::Node { id } => {
            let workspace = load_filtered(database, Some(&id), true)?;
            Ok(workspace
                .state
                .map_or(Value::Null, |state| state["nodes"][&id].clone()))
        }
        ReadQuery::Relations { id } => {
            let mut statement = database.prepare("SELECT source_id,target_id,relation_type FROM node_relations WHERE source_id=?1 OR target_id=?1 ORDER BY source_id,target_id").map_err(err)?;
            let rows = statement
                .query_map([id], |row| {
                    Ok(json!({
                        "source": row.get::<_, String>(0)?,
                        "target": row.get::<_, String>(1)?,
                        "type": row.get::<_, String>(2)?,
                    }))
                })
                .map_err(err)?;
            let relations: std::result::Result<Vec<_>, _> = rows.collect();
            Ok(json!(relations.map_err(err)?))
        }
        ReadQuery::Children {
            parent,
            offset,
            limit,
        } => list_nodes(database, Some(&parent), offset, limit),
        ReadQuery::Companies { offset, limit } => list_nodes(database, None, offset, limit),
    }
}

fn company_page(
    database: &Connection,
    offset: u32,
    limit: u32,
    query: &str,
    industry: Option<&str>,
    context: Option<&str>,
    status: Option<&str>,
) -> Result<Value> {
    let scope = "WITH RECURSIVE industry_scope(id) AS (
        SELECT id FROM nodes WHERE id=?1 UNION ALL SELECT child.id FROM nodes child JOIN industry_scope parent ON child.parent_id=parent.id
    ), context_scope(id) AS (
        SELECT id FROM nodes WHERE id=?2 UNION ALL SELECT child.id FROM nodes child JOIN context_scope parent ON child.parent_id=parent.id
    )";
    let filter = "FROM nodes WHERE type='company' AND deleted=0
        AND (?1 IS NULL OR json_extract(payload_json,'$.industry') IN industry_scope)
        AND (?2 IS NULL OR json_extract(payload_json,'$.industry') IN context_scope)
        AND (?3 IS NULL OR status=?3)
        AND instr(lower(title || ' ' || json_extract(payload_json,'$.code') || ' ' || coalesce(json_extract(payload_json,'$.props.products'),'')), lower(?4))>0";
    let total: u64 = database
        .query_row(
            &format!("{scope} SELECT COUNT(*) {filter}"),
            params![industry, context, status, query],
            |row| row.get(0),
        )
        .map_err(err)?;
    let mut statement = database
        .prepare(&format!(
            "{scope} SELECT id {filter} ORDER BY title,id LIMIT ?5 OFFSET ?6"
        ))
        .map_err(err)?;
    let rows = statement
        .query_map(
            params![industry, context, status, query, limit.min(1000), offset],
            |row| row.get::<_, String>(0),
        )
        .map_err(err)?;
    let identifiers: std::result::Result<Vec<_>, _> = rows.collect();
    Ok(json!({"ids": identifiers.map_err(err)?, "total":total}))
}

fn list_nodes(
    database: &Connection,
    parent: Option<&str>,
    offset: u32,
    limit: u32,
) -> Result<Value> {
    let condition = if parent.is_some() {
        "parent_id=?1"
    } else {
        "type='company' AND ?1 IS NULL"
    };
    let sql = format!("SELECT id,parent_id,type,title,status,version,payload_json FROM nodes WHERE deleted=0 AND {condition} ORDER BY title,id LIMIT ?2 OFFSET ?3");
    let mut statement = database.prepare(&sql).map_err(err)?;
    let rows = statement
        .query_map(params![parent, limit.min(1000), offset], |row| {
            Ok(json!({
                "id": row.get::<_, String>(0)?,
                "parent": row.get::<_, Option<String>>(1)?,
                "type": row.get::<_, String>(2)?,
                "title": row.get::<_, String>(3)?,
                "status": row.get::<_, String>(4)?,
                "version": row.get::<_, u64>(5)?,
                "metadata": row.get::<_, String>(6)?,
            }))
        })
        .map_err(err)?;
    let summaries: std::result::Result<Vec<_>, _> = rows.collect();
    Ok(json!(summaries.map_err(err)?))
}

fn required_str<'a>(node: &'a Value, key: &str) -> Result<&'a str> {
    node.get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("缺少文本字段 {key}"))
}
pub fn versions(database: &Connection) -> Result<Map<String, Value>> {
    let mut statement = database
        .prepare("SELECT id,version FROM nodes")
        .map_err(err)?;
    let rows = statement
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, u64>(1)?))
        })
        .map_err(err)?;
    let mut versions = Map::new();
    for row in rows {
        let (identifier, version) = row.map_err(err)?;
        versions.insert(identifier, json!(version));
    }
    Ok(versions)
}

fn node_version(database: &Connection, identifier: &str) -> Result<u64> {
    database
        .query_row(
            "SELECT version FROM nodes WHERE id=?1",
            [identifier],
            |row| row.get(0),
        )
        .optional()
        .map_err(err)
        .map(|version| version.unwrap_or(0))
}

fn normalize_node(node: &Value) -> Value {
    let mut normalized = node.clone();
    normalized["deleted"] = json!(node["deleted"].as_bool().unwrap_or(false));
    normalized
}

pub fn save(database: &mut Connection, snapshot: Value, expected_epoch: u64) -> Result<u64> {
    let transaction = database
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(err)?;
    let previous = load(&transaction)?;
    let epoch = commit_snapshot(&transaction, &snapshot, &previous, expected_epoch)?;
    transaction.commit().map_err(err)?;
    Ok(epoch)
}

fn commit_snapshot(
    database: &Connection,
    snapshot: &Value,
    previous: &LoadedWorkspace,
    expected_epoch: u64,
) -> Result<u64> {
    crate::validation::validate(snapshot)?;
    if previous.epoch != expected_epoch {
        return Err("知识库已被其他窗口修改。请先导出备份，再重新打开应用。".into());
    }
    let previous_nodes = previous
        .state
        .as_ref()
        .and_then(|state| state["nodes"].as_object());
    let nodes = snapshot["nodes"].as_object().ok_or("节点必须为对象")?;
    let mut settings = snapshot.as_object().ok_or("知识库必须为对象")?.clone();
    settings.remove("nodes");
    settings.remove("format");
    crate::projection::properties(database, &Value::Object(settings.clone()))?;
    let mut changed = previous.state.is_none();
    // 删除仅用于显式全库恢复；日常回收站操作仍是节点字段更新。
    if let Some(previous_nodes) = previous_nodes {
        for identifier in previous_nodes
            .keys()
            .filter(|identifier| !nodes.contains_key(*identifier))
        {
            database
                .execute("DELETE FROM nodes WHERE id=?1", [identifier])
                .map_err(err)?;
            changed = true;
        }
    }
    // 所有节点先落表，再写投影，允许同一事务新增互相关联的页面。
    let mut changed_nodes = Vec::new();
    for (identifier, node) in nodes {
        let previous_node = previous_nodes.and_then(|nodes| nodes.get(identifier));
        if previous_node.is_some_and(|previous| normalize_node(previous) == normalize_node(node)) {
            continue;
        }
        write_node(database, identifier, node)?;
        changed_nodes.push((identifier, node));
        changed = true;
    }
    // 先清除变更公司的旧证券，允许批量事务内交换证券标识。
    for (identifier, _) in &changed_nodes {
        database
            .execute("DELETE FROM securities WHERE company_id=?1", [identifier])
            .map_err(err)?;
    }
    for (identifier, node) in changed_nodes {
        crate::projection::node(database, identifier, node)?;
    }
    let settings_text = serde_json::to_string(&settings).map_err(err)?;
    let previous_settings: String = database
        .query_row(
            "SELECT settings_json FROM workspace_state WHERE singleton=1",
            [],
            |row| row.get(0),
        )
        .map_err(err)?;
    changed |=
        serde_json::from_str::<Value>(&previous_settings).map_err(err)? != Value::Object(settings);
    if !changed {
        return Ok(expected_epoch);
    }
    let next = expected_epoch.checked_add(1).ok_or("版本号超限")?;
    database
        .execute(
            "UPDATE workspace_state SET epoch=?1,initialized=1,settings_json=?2 WHERE singleton=1",
            params![next, settings_text],
        )
        .map_err(err)?;
    Ok(next)
}

fn write_node_fields(database: &Connection, identifier: &str, node: &Value) -> Result<()> {
    let mut payload = node.as_object().ok_or("节点不是对象")?.clone();
    for key in [
        "id", "parent", "type", "title", "body", "status", "deleted", "history", "historyTotal", "hasContentHistory",
    ] {
        payload.remove(key);
    }
    database.execute(
        "INSERT INTO nodes (id,parent_id,type,title,body_md,status,payload_json,deleted) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)
         ON CONFLICT(id) DO UPDATE SET parent_id=excluded.parent_id,type=excluded.type,title=excluded.title,
         body_md=excluded.body_md,status=excluded.status,payload_json=excluded.payload_json,deleted=excluded.deleted,version=nodes.version+1",
        params![
            identifier,
            node["parent"].as_str(),
            required_str(node, "type")?,
            required_str(node, "title")?,
            required_str(node, "body")?,
            required_str(node, "status")?,
            serde_json::to_string(&payload).map_err(err)?,
            node["deleted"].as_bool().unwrap_or(false),
        ],
    ).map_err(err)?;
    Ok(())
}

fn write_node(database: &Connection, identifier: &str, node: &Value) -> Result<()> {
    write_node_fields(database, identifier, node)?;
    let history = node["history"].as_array().ok_or("历史版本无效")?;
    database
        .execute(
            "DELETE FROM node_revisions WHERE node_id=?1 AND ordinal>=?2",
            params![identifier, history.len() as i64],
        )
        .map_err(err)?;
    let mut revision = database.prepare(
        "INSERT INTO node_revisions VALUES (?1,?2,?3) ON CONFLICT(node_id,ordinal) DO UPDATE SET snapshot_json=excluded.snapshot_json WHERE snapshot_json<>excluded.snapshot_json"
    ).map_err(err)?;
    for (ordinal, snapshot) in history.iter().enumerate() {
        revision
            .execute(params![identifier, ordinal as i64, snapshot.to_string()])
            .map_err(err)?;
    }
    Ok(())
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspacePatch {
    #[serde(default)]
    pub history_prepend: Vec<String>,
    pub nodes: Map<String, Value>,
    pub removed: Vec<String>,
    pub settings: Map<String, Value>,
    pub expected_versions: Map<String, Value>,
}

#[derive(Serialize)]
pub struct CommitResult {
    pub epoch: u64,
    pub versions: Map<String, Value>,
}

pub fn apply_patch(
    database: &mut Connection,
    patch: WorkspacePatch,
    expected_epoch: u64,
) -> Result<CommitResult> {
    incremental::apply_patch(database, patch, expected_epoch)
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RestoredWorkspace {
    pub epoch: u64,
    pub backup_path: String,
}

pub fn restore(
    database: &mut Connection,
    snapshot: Value,
    expected_epoch: u64,
    recovery_dir: &Path,
) -> Result<RestoredWorkspace> {
    crate::validation::validate(&snapshot)?;
    let previous = load(database)?;
    if previous.epoch != expected_epoch {
        return Err("知识库已被其他窗口修改，请重新打开后恢复".into());
    }
    previous.state.ok_or("知识库尚未初始化")?;
    let backup_path = crate::backup::create(database, recovery_dir, "before-restore-")?;
    let epoch = save(database, snapshot, expected_epoch)?;
    Ok(RestoredWorkspace {
        epoch,
        backup_path: backup_path.to_string_lossy().into_owned(),
    })
}

#[cfg(test)]
#[path = "storage_tests.rs"]
mod tests;

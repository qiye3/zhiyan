use rusqlite::{backup::Backup, Connection, OpenFlags};
use std::path::{Path, PathBuf};

pub fn check(database: &Connection) -> Result<(), String> {
    let integrity: String = database
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .map_err(|error| error.to_string())?;
    if integrity != "ok" {
        return Err(format!("数据库完整性检查失败：{integrity}"));
    }
    let mut foreign_keys = database
        .prepare("PRAGMA foreign_key_check")
        .map_err(|error| error.to_string())?;
    if foreign_keys.exists([]).map_err(|error| error.to_string())? {
        return Err("数据库存在失效引用".into());
    }
    Ok(())
}

// Backup API 同时读取主库和 WAL；目标是独立且完整的 SQLite 文件。
pub fn create(database: &Connection, directory: &Path, prefix: &str) -> Result<PathBuf, String> {
    std::fs::create_dir_all(directory).map_err(|error| error.to_string())?;
    let temporary = tempfile::Builder::new()
        .prefix(prefix)
        .suffix(".sqlite")
        .tempfile_in(directory)
        .map_err(|error| error.to_string())?;
    {
        let mut destination =
            Connection::open(temporary.path()).map_err(|error| error.to_string())?;
        Backup::new(database, &mut destination)
            .and_then(|backup| {
                backup.run_to_completion(256, std::time::Duration::from_millis(5), None)
            })
            .map_err(|error| error.to_string())?;
        check(&destination)?;
        destination
            .execute_batch("PRAGMA journal_mode=DELETE")
            .map_err(|error| error.to_string())?;
    }
    temporary
        .as_file()
        .sync_all()
        .map_err(|error| error.to_string())?;
    let (_, backup_path) = temporary.keep().map_err(|error| error.to_string())?;
    std::fs::File::open(directory)
        .and_then(|directory| directory.sync_all())
        .map_err(|error| error.to_string())?;
    Ok(backup_path)
}

pub fn preview(path: &Path) -> Result<serde_json::Value, String> {
    let source = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| error.to_string())?;
    check(&source)?;
    let version: i64 = source
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(|error| error.to_string())?;
    if !(1..=4).contains(&version) {
        return Err("不支持的数据库备份版本".into());
    }
    let state = crate::storage::load(&source)?
        .state
        .ok_or("备份尚未初始化")?;
    crate::validation::validate(&state)?;
    Ok(state)
}

pub struct PreparedBackup {
    pub _directory: tempfile::TempDir,
    pub path: PathBuf,
    pub state: serde_json::Value,
}

pub fn prepare(path: &Path) -> Result<PreparedBackup, String> {
    // 固定预览时的数据，确认前源文件被修改也不会更换待恢复内容。
    let directory = tempfile::tempdir().map_err(|error| error.to_string())?;
    let source = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| error.to_string())?;
    let copy = create(&source, directory.path(), "selected-")?;
    preview(&copy)?;
    let database = crate::storage::open(&copy)?;
    let state = crate::storage::load(&database)?
        .state
        .ok_or("备份尚未初始化")?;
    Ok(PreparedBackup {
        _directory: directory,
        path: copy,
        state,
    })
}

pub fn restore(
    database: &mut Connection,
    selected: &PreparedBackup,
    expected_epoch: u64,
    recovery_dir: &Path,
) -> Result<crate::storage::RestoredWorkspace, String> {
    let previous = crate::storage::load(database)?;
    if previous.epoch != expected_epoch {
        return Err("知识库已被其他窗口修改，请重新打开后恢复".into());
    }
    let backup_path = create(database, recovery_dir, "before-database-restore-")?;
    let next_epoch = expected_epoch.checked_add(1).ok_or("版本号超限")?;
    let maximum_version: u64 = database
        .query_row("SELECT COALESCE(MAX(version),0) FROM nodes", [], |row| {
            row.get(0)
        })
        .map_err(|error| error.to_string())?;
    let source = crate::storage::open(&selected.path)?;
    source
        .execute(
            "UPDATE workspace_state SET epoch=?1 WHERE singleton=1",
            [next_epoch],
        )
        .map_err(|error| error.to_string())?;
    source
        .execute(
            "UPDATE nodes SET version=?1",
            [maximum_version.checked_add(1).ok_or("节点版本超限")?],
        )
        .map_err(|error| error.to_string())?;
    check(&source)?;
    drop(source);
    // 写锁内再次检查版本，再原子替换所有业务表，避免其他进程在预览后提交而被覆盖。
    database
        .execute(
            "ATTACH DATABASE ?1 AS restored",
            [selected.path.to_string_lossy().as_ref()],
        )
        .map_err(|error| error.to_string())?;
    let restored = replace_tables(database, expected_epoch);
    let detached = database
        .execute_batch("DETACH DATABASE restored")
        .map_err(|error| error.to_string());
    restored?;
    detached?;
    Ok(crate::storage::RestoredWorkspace {
        epoch: next_epoch,
        backup_path: backup_path.to_string_lossy().into_owned(),
    })
}

fn replace_tables(database: &mut Connection, expected_epoch: u64) -> Result<(), String> {
    let transaction = database
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    let epoch: u64 = transaction
        .query_row(
            "SELECT epoch FROM workspace_state WHERE singleton=1",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if epoch != expected_epoch {
        return Err("知识库已被其他窗口修改，请重新打开后恢复".into());
    }
    transaction
        .execute_batch("PRAGMA defer_foreign_keys=ON")
        .map_err(|error| error.to_string())?;
    // 先清子表，避免删除节点时的级联操作影响恢复中的记录。
    let tables = [
        "ai_conversations",
        "ai_settings",
        "image_assets",
        "node_properties",
        "securities",
        "industry_memberships",
        "node_relations",
        "node_tags",
        "saved_views",
        "node_revisions",
        "templates",
        "import_batches",
        "nodes",
        "industry_categories",
        "property_definitions",
        "node_types",
        "relation_types",
        "tags",
        "workspace_state",
    ];
    for table in tables {
        transaction
            .execute(&format!("DELETE FROM main.{table}"), [])
            .map_err(|error| error.to_string())?;
    }
    for table in tables.iter().rev() {
        transaction
            .execute(
                &format!("INSERT INTO main.{table} SELECT * FROM restored.{table}"),
                [],
            )
            .map_err(|error| format!("恢复表 {table} 失败：{error}"))?;
    }
    check(&transaction)?;
    transaction
        .commit()
        .map_err(|error| format!("恢复提交失败：{error}"))
}

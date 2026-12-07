use super::*;

fn snapshot() -> Value {
    let mut nodes = Map::new();
    for module in [
        "macro",
        "market",
        "industry",
        "chain",
        "theme",
        "companies",
        "method",
        "cases",
        "personal",
        "sources",
    ] {
        nodes.insert(module.into(), json!({
            "id": module, "parent": null, "type": "module", "title": module,
            "deleted": false, "body": "", "status": "待研究", "tags": [], "props": {}, "relations": [], "history": []
        }));
    }
    nodes.insert(
        "research".into(),
        json!({
            "id": "research", "parent": "personal", "type": "article", "title": "中文研究",
            "body": "# 投资研究\n\n中文正文", "status": "初步研究", "tags": ["样本"],
            "deleted": false, "props": {"products": "产品"}, "relations": ["industry"],
            "history": [{"at": "2026-11-27T00:00:00Z", "reason": "编辑", "title": "旧标题",
                "body": "旧内容", "status": "待研究", "props": {}}]
        }),
    );
    for node in nodes.values_mut() {
        node["deleted"] = json!(false);
    }
    json!({"format": "zhiyan-prototype-v1", "nodes": nodes, "fav": ["research"], "customAttrs": [], "dark": true})
}

#[test]
fn custom_library_directories_save_move_and_restart() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("custom-directories.sqlite");
    let original = snapshot();
    let mut database = open(&path).unwrap();
    save(&mut database, original.clone(), 0).unwrap();
    let mut settings = original.as_object().unwrap().clone();
    settings.remove("nodes");
    settings.remove("format");
    let mut directories = Map::new();
    for (identifier, parent) in [("custom_root", Value::Null), ("custom_child", json!("custom_root"))] {
        directories.insert(identifier.into(), json!({
            "id": identifier, "title": identifier, "parent": parent,
            "type": "module", "custom": true, "body": "", "status": "待研究",
            "tags": [], "props": {}, "relations": [], "history": []
        }));
    }
    let patch = WorkspacePatch {
        history_prepend: Vec::new(),
        nodes: directories,
        removed: Vec::new(),
        settings,
        expected_versions: Map::from_iter([
            ("custom_root".into(), json!(0)),
            ("custom_child".into(), json!(0)),
        ]),
    };
    apply_patch(&mut database, patch, 1).unwrap();
    let created = load(&database).unwrap().state.unwrap();
    let mut moved = created["nodes"]["custom_child"].clone();
    moved["parent"] = Value::Null;
    let patch = patch_for(&database, "custom_child", moved);
    apply_patch(&mut database, patch, 2).unwrap();
    drop(database);
    let database = open(&path).unwrap();
    let restored = load(&database).unwrap().state.unwrap();
    assert!(restored["nodes"]["custom_root"]["parent"].is_null());
    assert!(restored["nodes"]["custom_child"]["parent"].is_null());
    assert_eq!(restored["nodes"]["industry"], original["nodes"]["industry"]);
    assert_eq!(schema_version(&database).unwrap(), 4);
}

#[test]
fn disk_roundtrip_concurrency_and_failure_rollback() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("knowledge.sqlite");
    let original = snapshot();
    {
        let mut database = open(&path).unwrap();
        assert!(load(&database).unwrap().state.is_none());
        assert_eq!(save(&mut database, original.clone(), 0).unwrap(), 1);
    }
    let mut database = open(&path).unwrap();
    assert_eq!(load(&database).unwrap().state.unwrap(), original);
    let mut second_window = open(&path).unwrap();
    assert_eq!(save(&mut database, original.clone(), 1).unwrap(), 1);
    let mut committed = original.clone();
    committed["dark"] = json!(false);
    assert_eq!(save(&mut database, committed.clone(), 1).unwrap(), 2);
    assert!(save(&mut second_window, original.clone(), 1).is_err());
    database.execute_batch("CREATE TRIGGER fail_write BEFORE INSERT ON nodes BEGIN SELECT RAISE(ABORT, '模拟磁盘写入失败'); END;").unwrap();
    let mut changed = original.clone();
    changed["nodes"]["research"]["body"] = json!("不能写入");
    assert!(save(&mut database, changed, 2).is_err());
    assert_eq!(load(&database).unwrap().epoch, 2);
    assert_eq!(load(&database).unwrap().state.unwrap(), committed);
    database.execute_batch("DROP TRIGGER fail_write").unwrap();
    assert_eq!(save(&mut database, original, 2).unwrap(), 3);
}

#[test]
fn restore_backs_up_and_never_replaces_data_if_backup_fails() {
    let directory = tempfile::tempdir().unwrap();
    let recovery = directory.path().join("recovery");
    let mut database = open(&directory.path().join("knowledge.sqlite")).unwrap();
    let original = snapshot();
    save(&mut database, original.clone(), 0).unwrap();
    let mut imported = original.clone();
    imported["nodes"]["research"]["body"] = json!("导入的研究");
    std::fs::write(&recovery, "目录被同名文件占用").unwrap();
    assert!(restore(&mut database, imported.clone(), 1, &recovery).is_err());
    assert_eq!(load(&database).unwrap().state.unwrap(), original);
    std::fs::remove_file(&recovery).unwrap();
    let result = restore(&mut database, imported.clone(), 1, &recovery).unwrap();
    assert_eq!(result.epoch, 2);
    let backup = crate::backup::preview(Path::new(&result.backup_path)).unwrap();
    assert_eq!(backup, original);
    assert_eq!(load(&database).unwrap().state.unwrap(), imported);
    restore(&mut database, backup, 2, &recovery).unwrap();
    assert_eq!(load(&database).unwrap().state.unwrap(), original);
}

#[test]
fn invalid_payloads_cannot_replace_existing_research() {
    let mut database = Connection::open_in_memory().unwrap();
    initialize(&database).unwrap();
    let original = snapshot();
    save(&mut database, original.clone(), 0).unwrap();
    let mutations = [
        ("relations", json!(["missing"])),
        ("relations", json!(["industry", "industry"])),
        ("props", json!({"products": 12})),
        ("history", json!([{"body": "损坏版本"}])),
        ("tags", json!(null)),
        ("parent", json!("research")),
        ("status", json!("未知状态")),
    ];
    for (field, invalid) in mutations {
        let mut payload = original.clone();
        payload["nodes"]["research"][field] = invalid;
        assert!(save(&mut database, payload, 1).is_err(), "{field}");
        assert_eq!(load(&database).unwrap().state.unwrap(), original);
    }
    database.pragma_update(None, "user_version", 5).unwrap();
    assert!(initialize(&database).is_err());
}

#[test]
fn theme_color_roundtrip_and_validation() {
    let mut database = Connection::open_in_memory().unwrap();
    initialize(&database).unwrap();
    let mut workspace = snapshot();
    workspace["themeColor"] = json!("#7c3aed");
    save(&mut database, workspace.clone(), 0).unwrap();
    assert_eq!(
        load(&database).unwrap().state.unwrap()["themeColor"],
        "#7c3aed"
    );
    for invalid in [json!("url(file:///tmp/test)"), json!("#fff"), json!(123)] {
        workspace["themeColor"] = invalid;
        assert!(save(&mut database, workspace.clone(), 1).is_err());
    }
    assert_eq!(
        load(&database).unwrap().state.unwrap()["themeColor"],
        "#7c3aed"
    );
}

fn legacy_fixture() -> Value {
    serde_json::from_str(include_str!("../../tests/fixtures/workspace-v1.json")).unwrap()
}

fn patch_for(database: &Connection, identifier: &str, node: Value) -> WorkspacePatch {
    let state = load(database).unwrap().state.unwrap();
    let mut settings = state.as_object().unwrap().clone();
    settings.remove("nodes");
    settings.remove("format");
    WorkspacePatch {
        history_prepend: Vec::new(),
        nodes: Map::from_iter([(identifier.into(), node)]),
        removed: Vec::new(),
        settings,
        expected_versions: Map::from_iter([(
            identifier.into(),
            versions(database).unwrap()[identifier].clone(),
        )]),
    }
}

#[test]
fn legacy_sqlite_and_json_are_lossless_and_migration_is_repeat_safe() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("legacy.sqlite");
    std::fs::write(
        &path,
        include_bytes!("../../tests/fixtures/workspace-v1.sqlite"),
    )
    .unwrap();
    let expected = legacy_fixture();
    let database = open(&path).unwrap();
    assert_eq!(schema_version(&database).unwrap(), 4);
    assert_eq!(load(&database).unwrap().state.unwrap(), expected);
    assert_eq!(load(&database).unwrap().epoch, 7);
    assert_eq!(
        read(
            &database,
            ReadQuery::Node {
                id: "local_moved".into()
            }
        )
        .unwrap(),
        expected["nodes"]["local_moved"]
    );
    let children = read(
        &database,
        ReadQuery::Children {
            parent: "local_industry".into(),
            offset: 0,
            limit: 100,
        },
    )
    .unwrap();
    assert_eq!(children.as_array().unwrap().len(), 1);
    assert_eq!(children[0]["id"], "local_moved");
    let relations = read(
        &database,
        ReadQuery::Relations {
            id: "local_company".into(),
        },
    )
    .unwrap();
    assert_eq!(relations[0]["source"], "local_moved");
    assert_eq!(
        database
            .query_row("SELECT COUNT(*) FROM securities", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        1
    );
    assert_eq!(
        database
            .query_row("SELECT COUNT(*) FROM industry_categories", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        0
    );
    drop(database);
    let database = open(&path).unwrap();
    assert_eq!(load(&database).unwrap().state.unwrap(), expected);
    let backups: Vec<_> = std::fs::read_dir(directory.path().join("upgrade-backups"))
        .unwrap()
        .collect();
    assert_eq!(backups.len(), 1);
    let backup = Connection::open(backups[0].as_ref().unwrap().path()).unwrap();
    assert_eq!(schema_version(&backup).unwrap(), 1);
    assert_eq!(load(&backup).unwrap().state.unwrap(), expected);
    let mut imported = open(&directory.path().join("json.sqlite")).unwrap();
    save(&mut imported, expected.clone(), 0).unwrap();
    assert_eq!(load(&imported).unwrap().state.unwrap(), expected);
}

#[test]
fn failed_migration_rolls_back_and_keeps_the_upgrade_backup() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("legacy.sqlite");
    std::fs::write(
        &path,
        include_bytes!("../../tests/fixtures/workspace-v1.sqlite"),
    )
    .unwrap();
    let database = Connection::open(&path).unwrap();
    // 与迁移新表冲突，强制验证 ALTER TABLE 后的失败也会整体回滚。
    database
        .execute_batch("CREATE TABLE templates (test TEXT)")
        .unwrap();
    drop(database);
    assert!(open(&path).is_err());
    let database = Connection::open(&path).unwrap();
    assert_eq!(schema_version(&database).unwrap(), 1);
    assert!(database.prepare("SELECT version FROM nodes").is_err());
    assert_eq!(load(&database).unwrap().state.unwrap(), legacy_fixture());
    assert_eq!(
        std::fs::read_dir(directory.path().join("upgrade-backups"))
            .unwrap()
            .count(),
        1
    );
    database.pragma_update(None, "user_version", 99).unwrap();
    drop(database);
    assert!(open(&path).is_err());
    let database = Connection::open(&path).unwrap();
    assert_eq!(schema_version(&database).unwrap(), 99);
}

#[test]
fn patches_touch_only_changed_pages_and_reject_stale_node_versions() {
    let mut database = Connection::open_in_memory().unwrap();
    initialize(&database).unwrap();
    let original = legacy_fixture();
    save(&mut database, original.clone(), 0).unwrap();
    database.execute_batch("CREATE TRIGGER protect_unchanged BEFORE UPDATE ON nodes WHEN OLD.id<>'local_moved' BEGIN SELECT RAISE(ABORT,'重写了未修改页面'); END;
        CREATE TRIGGER protect_history BEFORE UPDATE ON node_revisions BEGIN SELECT RAISE(ABORT,'重写了未修改历史'); END;
        CREATE TRIGGER protect_history_delete BEFORE DELETE ON node_revisions BEGIN SELECT RAISE(ABORT,'删除了未修改历史'); END;").unwrap();
    let mut changed = original["nodes"]["local_moved"].clone();
    changed["body"] = json!("新内容");
    let stale = patch_for(&database, "local_moved", changed.clone());
    let patch = patch_for(&database, "local_moved", changed);
    let result = apply_patch(&mut database, patch, 1).unwrap();
    assert_eq!(result.epoch, 2);
    assert_eq!(versions(&database).unwrap()["local_moved"], 2);
    assert_eq!(versions(&database).unwrap()["local_company"], 1);
    assert!(apply_patch(&mut database, stale, 2).is_err());
    let saved = load(&database).unwrap().state.unwrap();
    for (field, invalid) in [
        ("parent", json!("missing")),
        ("parent", json!("local_moved")),
        ("relations", json!(["missing"])),
        ("props", json!({"products":17})),
    ] {
        let mut invalid_node = saved["nodes"]["local_moved"].clone();
        invalid_node[field] = invalid;
        let patch = patch_for(&database, "local_moved", invalid_node);
        assert!(apply_patch(&mut database, patch, 2).is_err());
        assert_eq!(load(&database).unwrap().state.unwrap(), saved);
    }
}

#[test]
fn native_backup_restores_complete_tables_and_freezes_preview() {
    let directory = tempfile::tempdir().unwrap();
    let mut database = open(&directory.path().join("knowledge.sqlite")).unwrap();
    let original = legacy_fixture();
    save(&mut database, original.clone(), 0).unwrap();
    database
        .execute(
            "INSERT INTO templates VALUES ('test','note','模板','# 模板','{}')",
            [],
        )
        .unwrap();
    let backup = crate::backup::create(&database, directory.path(), "manual-").unwrap();
    let prepared = crate::backup::prepare(&backup).unwrap();
    let mut changed = original.clone();
    changed["nodes"]["local_moved"]["body"] = json!("备份后修改");
    save(&mut database, changed, 1).unwrap();
    database.execute("DELETE FROM templates", []).unwrap();
    std::fs::write(&backup, "源文件被替换").unwrap();
    let restored = crate::backup::restore(
        &mut database,
        &prepared,
        2,
        &directory.path().join("recovery"),
    )
    .unwrap();
    assert_eq!(restored.epoch, 3);
    assert_eq!(load(&database).unwrap().state.unwrap(), original);
    assert_eq!(
        database
            .query_row("SELECT title FROM templates WHERE id='test'", [], |row| row
                .get::<_, String>(0))
            .unwrap(),
        "模板"
    );
    assert_eq!(
        crate::backup::preview(Path::new(&restored.backup_path)).unwrap()["nodes"]["local_moved"]
            ["body"],
        "备份后修改"
    );
    crate::backup::check(&database).unwrap();
}

#[test]
fn six_thousand_virtual_companies_scale_and_restart() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("scale.sqlite");
    let mut database = open(&path).unwrap();
    let mut workspace = legacy_fixture();
    let template = workspace["nodes"]["local_company"].clone();
    workspace["nodes"]
        .as_object_mut()
        .unwrap()
        .remove("local_company");
    workspace["nodes"]["local_moved"]["relations"] = json!([]);
    workspace["nodes"]["local_compare"]["compare"]["members"] = json!([]);
    for ordinal in 0..6000 {
        let identifier = format!("virtual_{ordinal:06}");
        let mut company = template.clone();
        company["id"] = json!(identifier);
        company["title"] = json!(format!("虚拟测试公司{ordinal:06}"));
        company["code"] = json!(format!("{ordinal:06}"));
        workspace["nodes"][&identifier] = company;
    }
    let start = std::time::Instant::now();
    save(&mut database, workspace.clone(), 0).unwrap();
    let initial_ms = start.elapsed().as_millis();
    let start = std::time::Instant::now();
    let companies = read(
        &database,
        ReadQuery::Companies {
            offset: 0,
            limit: 1000,
        },
    )
    .unwrap();
    let list_ms = start.elapsed().as_millis();
    assert_eq!(companies.as_array().unwrap().len(), 1000);
    // 审计触发器直接证明单页提交没有改写其余 6,000 个页面及历史。
    database.execute_batch("CREATE TRIGGER protect_scale BEFORE UPDATE ON nodes WHEN OLD.id<>'virtual_000001' BEGIN SELECT RAISE(ABORT,'整库重写'); END;
        CREATE TRIGGER protect_scale_history BEFORE DELETE ON node_revisions BEGIN SELECT RAISE(ABORT,'历史重写'); END;").unwrap();
    let mut company = workspace["nodes"]["virtual_000001"].clone();
    company["body"] = json!("单页规模验收");
    let patch = patch_for(&database, "virtual_000001", company);
    let start = std::time::Instant::now();
    apply_patch(&mut database, patch, 1).unwrap();
    let save_ms = start.elapsed().as_millis();
    drop(database);
    let start = std::time::Instant::now();
    let database = open(&path).unwrap();
    let restored = load(&database).unwrap().state.unwrap();
    let restart_ms = start.elapsed().as_millis();
    assert_eq!(restored["nodes"]["virtual_000001"]["body"], "单页规模验收");
    assert_eq!(restored["nodes"].as_object().unwrap().len(), 6014);
    let database_bytes = std::fs::metadata(&path).unwrap().len();
    println!("SCALE virtual_companies=6000 initial_ms={initial_ms} list_1000_ms={list_ms} single_save_ms={save_ms} restart_ms={restart_ms} database_bytes={database_bytes}");
}

#[test]
fn native_restore_failure_rolls_back_all_tables() {
    let directory = tempfile::tempdir().unwrap();
    let mut database = open(&directory.path().join("knowledge.sqlite")).unwrap();
    let original = legacy_fixture();
    save(&mut database, original.clone(), 0).unwrap();
    let backup = crate::backup::create(&database, directory.path(), "manual-").unwrap();
    let prepared = crate::backup::prepare(&backup).unwrap();
    let mut changed = original.clone();
    changed["nodes"]["local_moved"]["body"] = json!("恢复失败时仍要保留");
    save(&mut database, changed.clone(), 1).unwrap();
    database.execute_batch("CREATE TRIGGER fail_restore BEFORE INSERT ON node_revisions BEGIN SELECT RAISE(ABORT,'模拟恢复写入失败'); END;").unwrap();
    assert!(crate::backup::restore(
        &mut database,
        &prepared,
        2,
        &directory.path().join("recovery")
    )
    .is_err());
    assert_eq!(load(&database).unwrap().state.unwrap(), changed);
    assert_eq!(load(&database).unwrap().epoch, 2);
    crate::backup::check(&database).unwrap();
}

#[test]
fn multi_page_patch_failure_preserves_every_page_and_version() {
    let mut database = Connection::open_in_memory().unwrap();
    initialize(&database).unwrap();
    let original = legacy_fixture();
    save(&mut database, original.clone(), 0).unwrap();
    let mut moved = original["nodes"]["local_moved"].clone();
    moved["body"] = json!("批量修改一");
    let mut deleted = original["nodes"]["local_deleted"].clone();
    deleted["body"] = json!("批量修改二");
    let mut patch = patch_for(&database, "local_moved", moved);
    patch.nodes.insert("local_deleted".into(), deleted);
    patch
        .expected_versions
        .insert("local_deleted".into(), json!(1));
    database.execute_batch("CREATE TRIGGER fail_second BEFORE INSERT ON nodes WHEN NEW.id='local_deleted' BEGIN SELECT RAISE(ABORT,'模拟批量失败'); END;").unwrap();
    assert!(apply_patch(&mut database, patch, 1).is_err());
    assert_eq!(load(&database).unwrap().state.unwrap(), original);
    assert_eq!(versions(&database).unwrap()["local_moved"], 1);
}

#[test]
fn company_page_filters_literal_queries_and_personal_industry_descendants() {
    let mut database = Connection::open_in_memory().unwrap();
    initialize(&database).unwrap();
    save(&mut database, legacy_fixture(), 0).unwrap();
    let page = read(
        &database,
        ReadQuery::CompanyPage {
            offset: 0,
            limit: 50,
            query: "000001".into(),
            industry: Some("industry".into()),
            context: None,
            status: Some("初步研究".into()),
        },
    )
    .unwrap();
    assert_eq!(page["total"], 1);
    assert_eq!(page["ids"][0], "local_company");
    let literal = read(
        &database,
        ReadQuery::CompanyPage {
            offset: 0,
            limit: 50,
            query: "%".into(),
            industry: None,
            context: None,
            status: None,
        },
    )
    .unwrap();
    assert_eq!(literal["total"], 0);
}

#[test]
fn value_chain_roundtrip_backup_and_invalid_links() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("knowledge.sqlite");
    let mut original = legacy_fixture();
    original["nodes"]["local_industry"]["valueChain"] = json!([
        {"title": "研究环节", "description": "公司与研究资料", "links": ["local_company", "local_moved"]}
    ]);
    original["nodes"]["local_industry"]["history"] = json!([{
        "at": "2026-11-28T00:00:00Z", "reason": "修改产业链", "title": "行业",
        "body": "", "status": "待研究", "props": {},
        "valueChain": [{"title": "旧环节", "description": "", "links": ["local_company"]}]
    }]);
    {
        let mut database = open(&path).unwrap();
        save(&mut database, original.clone(), 0).unwrap();
    }
    let mut database = open(&path).unwrap();
    assert_eq!(load(&database).unwrap().state.unwrap(), original);
    let backup_path = crate::backup::create(&database, directory.path(), "chain-").unwrap();
    assert_eq!(crate::backup::preview(&backup_path).unwrap(), original);
    for links in [
        json!(["missing"]),
        json!(["local_company", "local_company"]),
        json!([12]),
    ] {
        let mut invalid = original.clone();
        invalid["nodes"]["local_industry"]["valueChain"][0]["links"] = links;
        assert!(save(&mut database, invalid, 1).is_err());
        assert_eq!(load(&database).unwrap().state.unwrap(), original);
    }
    let mut invalid_history = original.clone();
    invalid_history["nodes"]["local_industry"]["history"][0]["valueChain"][0]["links"] =
        json!(["missing"]);
    assert!(save(&mut database, invalid_history, 1).is_err());
    assert_eq!(load(&database).unwrap().state.unwrap(), original);
}


#[test]
fn highlight_color_roundtrip_and_validation() {
    let mut database = Connection::open_in_memory().unwrap();
    initialize(&database).unwrap();
    let mut workspace = snapshot();
    workspace["highlightColor"] = json!("#FFE082");
    workspace["themeColor"] = json!("#176e68");
    workspace["nodes"]["research"]["body"] = json!("==重点== 和 `==原文==`");
    save(&mut database, workspace.clone(), 0).unwrap();
    assert_eq!(load(&database).unwrap().state.unwrap(), workspace);
    for invalid in [
        json!("url(file:///tmp/test)"),
        json!("#fff"),
        json!(null),
        json!(123),
    ] {
        let mut invalid_workspace = workspace.clone();
        invalid_workspace["highlightColor"] = invalid;
        assert!(save(&mut database, invalid_workspace, 1).is_err());
    }
    assert_eq!(load(&database).unwrap().state.unwrap(), workspace);
}

#[test]
fn overview_defers_history_and_prepend_preserves_existing_revision_text() {
    let mut database = Connection::open_in_memory().unwrap();
    initialize(&database).unwrap();
    let original = snapshot();
    save(&mut database, original.clone(), 0).unwrap();
    let overview = load_overview(&database).unwrap().state.unwrap();
    assert_eq!(overview["nodes"]["research"]["history"], json!([]));
    assert_eq!(overview["nodes"]["research"]["historyTotal"], 1);
    assert_eq!(overview["nodes"]["research"]["body"], original["nodes"]["research"]["body"]);
    database.execute_batch("CREATE TRIGGER protect_revision_text BEFORE UPDATE OF snapshot_json ON node_revisions BEGIN SELECT RAISE(ABORT,'重写了旧历史正文'); END;
        CREATE TRIGGER protect_revision_delete BEFORE DELETE ON node_revisions BEGIN SELECT RAISE(ABORT,'删除了旧历史'); END;").unwrap();
    let mut node = original["nodes"]["research"].clone();
    let revision = json!({
        "at": "2026-11-29T00:00:00Z", "reason": "阅读高亮", "title": "中文研究",
        "body": "修改前正文", "status": "初步研究", "props": {}
    });
    node["body"] = json!("==修改后正文==");
    node["history"] = json!([revision.clone()]);
    let mut patch = patch_for(&database, "research", node);
    patch.history_prepend = vec!["research".into()];
    apply_patch(&mut database, patch, 1).unwrap();
    let history = read_history(&database, "research").unwrap();
    assert_eq!(history, json!([revision, original["nodes"]["research"]["history"][0]]));
    assert_eq!(load_overview(&database).unwrap().state.unwrap()["nodes"]["research"]["historyTotal"], 2);
    let ordinals: Vec<i64> = database.prepare("SELECT ordinal FROM node_revisions WHERE node_id='research' ORDER BY ordinal").unwrap()
        .query_map([], |row| row.get(0)).unwrap().collect::<std::result::Result<_, _>>().unwrap();
    assert_eq!(ordinals, vec![0, 1]);
    let mut invalid = original["nodes"]["research"].clone();
    invalid["history"] = json!([{"body":"无效历史"}]);
    let mut patch = patch_for(&database, "research", invalid);
    patch.history_prepend = vec!["research".into()];
    assert!(apply_patch(&mut database, patch, 2).is_err());
    assert_eq!(read_history(&database, "research").unwrap(), history);
}

#[test]
fn lightweight_settings_keep_validation_and_do_not_rewrite_pages() {
    let mut database = Connection::open_in_memory().unwrap();
    initialize(&database).unwrap();
    let original = snapshot();
    save(&mut database, original.clone(), 0).unwrap();
    database.execute_batch("CREATE TRIGGER protect_settings_nodes BEFORE UPDATE ON nodes BEGIN SELECT RAISE(ABORT,'设置改写了页面'); END;
        CREATE TRIGGER protect_settings_history BEFORE UPDATE ON node_revisions BEGIN SELECT RAISE(ABORT,'设置改写了历史'); END;").unwrap();
    let mut patch = patch_for(&database, "research", original["nodes"]["research"].clone());
    patch.nodes.clear();
    patch.expected_versions.clear();
    patch.settings.insert("session".into(), json!({"scroll": 120}));
    apply_patch(&mut database, patch, 1).unwrap();
    assert_eq!(load(&database).unwrap().state.unwrap()["nodes"], original["nodes"]);
    for (field, value) in [("fav", json!(["missing"])), ("highlightColor", json!("bad"))] {
        let mut patch = patch_for(&database, "research", original["nodes"]["research"].clone());
        patch.nodes.clear();
        patch.expected_versions.clear();
        patch.settings.insert(field.into(), value);
        assert!(apply_patch(&mut database, patch, 2).is_err());
    }
    assert_eq!(load(&database).unwrap().epoch, 2);
}

#[test]
fn ai_migration_and_native_backup_restore_conversations_without_touching_notes() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("ai.sqlite");
    let mut database = open(&path).unwrap();
    let original = snapshot();
    save(&mut database, original.clone(), 0).unwrap();
    database.execute_batch("DROP TABLE ai_conversations; DROP TABLE ai_settings; PRAGMA user_version=3;").unwrap();
    drop(database);
    let mut database = open(&path).unwrap();
    assert_eq!(load(&database).unwrap().state.unwrap(), original);
    database.execute("INSERT INTO ai_settings VALUES(1,?1)", ["{\"active\":\"codex\"}"]).unwrap();
    database.execute("INSERT INTO ai_conversations VALUES('chat','测试会话','2026-12-07',?1)", ["{\"messages\":[{\"content\":\"公式 $x$\"}]}"]).unwrap();
    let backup = crate::backup::create(&database, directory.path(), "ai-backup-").unwrap();
    let prepared = crate::backup::prepare(&backup).unwrap();
    database.execute("DELETE FROM ai_conversations", []).unwrap();
    crate::backup::restore(&mut database, &prepared, 1, directory.path()).unwrap();
    let restored: String = database.query_row("SELECT payload_json FROM ai_conversations WHERE id='chat'", [], |row| row.get(0)).unwrap();
    assert!(restored.contains("公式 $x$"));
    assert_eq!(load(&database).unwrap().state.unwrap(), original);
}

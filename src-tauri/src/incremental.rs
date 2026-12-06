use super::*;

fn header(database: &Connection) -> Result<(u64, bool, Value)> {
    let (epoch, initialized, settings): (u64, bool, String) = database
        .query_row(
            "SELECT epoch,initialized,settings_json FROM workspace_state WHERE singleton=1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .map_err(err)?;
    Ok((
        epoch,
        initialized,
        serde_json::from_str(&settings).map_err(err)?,
    ))
}

fn chain_targets(value: &Value, pending: &mut Vec<String>) {
    for stage in value.as_array().into_iter().flatten() {
        pending.extend(
            stage["links"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(str::to_owned),
        );
    }
}

fn referenced_nodes(node: &Value, pending: &mut Vec<String>) {
    for field in ["parent", "industry"] {
        if let Some(identifier) = node[field].as_str() {
            pending.push(identifier.into());
        }
    }
    pending.extend(
        node["relations"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(str::to_owned),
    );
    pending.extend(
        node["compare"]["members"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(str::to_owned),
    );
    chain_targets(&node["valueChain"], pending);
    for revision in node["history"].as_array().into_iter().flatten() {
        chain_targets(&revision["valueChain"], pending);
    }
}

fn metadata(database: &Connection, patch: &WorkspacePatch) -> Result<Map<String, Value>> {
    let mut pending: Vec<String> = [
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
    ]
    .into_iter()
    .map(str::to_owned)
    .collect();
    pending.extend(patch.nodes.keys().cloned());
    pending.extend(
        patch
            .settings
            .get("fav")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(str::to_owned),
    );
    for node in patch.nodes.values() {
        referenced_nodes(node, &mut pending);
    }
    let mut statement = database
        .prepare("SELECT id,parent_id,type FROM nodes WHERE id=?1")
        .map_err(err)?;
    let mut nodes = Map::new();
    let mut visited = std::collections::HashSet::new();
    while let Some(identifier) = pending.pop() {
        if !visited.insert(identifier.clone()) {
            continue;
        }
        let fields = statement
            .query_row([&identifier], |row| {
                Ok(json!({
                    "id": row.get::<_, String>(0)?,
                    "parent": row.get::<_, Option<String>>(1)?,
                    "type": row.get::<_, String>(2)?,
                }))
            })
            .optional()
            .map_err(err)?;
        if let Some(fields) = fields {
            if let Some(parent) = fields["parent"].as_str() {
                pending.push(parent.into());
            }
            nodes.insert(identifier, fields);
        }
    }
    Ok(nodes)
}

fn settings_references(database: &Connection, settings: &Value) -> Result<Map<String, Value>> {
    let mut nodes = Map::new();
    if let Some(favorites) = settings["fav"].as_array() {
        for favorite in favorites {
            if let Some(identifier) = favorite.as_str() {
                if node_version(database, identifier)? > 0 {
                    nodes.insert(identifier.into(), Value::Null);
                }
            }
        }
    }
    Ok(nodes)
}

fn finish_settings(
    database: &Connection,
    settings: &Map<String, Value>,
    epoch: u64,
    changed: bool,
) -> Result<u64> {
    if !changed {
        return Ok(epoch);
    }
    let next = epoch.checked_add(1).ok_or("版本号超限")?;
    database
        .execute(
            "UPDATE workspace_state SET epoch=?1,initialized=1,settings_json=?2 WHERE singleton=1",
            params![next, serde_json::to_string(settings).map_err(err)?],
        )
        .map_err(err)?;
    Ok(next)
}

fn prepend_history(database: &Connection, identifier: &str, history: &[Value]) -> Result<()> {
    if history.is_empty() {
        return Ok(());
    }
    // 只移动序号，不重新编码旧正文；两步移动避免主键碰撞，事务内保持原格式。
    database
        .execute(
            "UPDATE node_revisions SET ordinal=-ordinal-1 WHERE node_id=?1",
            [identifier],
        )
        .map_err(err)?;
    database
        .execute(
            "UPDATE node_revisions SET ordinal=-ordinal-1+?2 WHERE node_id=?1",
            params![identifier, history.len() as i64],
        )
        .map_err(err)?;
    let mut statement = database
        .prepare("INSERT INTO node_revisions VALUES (?1,?2,?3)")
        .map_err(err)?;
    for (ordinal, revision) in history.iter().enumerate() {
        statement
            .execute(params![identifier, ordinal as i64, revision.to_string()])
            .map_err(err)?;
    }
    Ok(())
}

fn comparable_node(node: &Value) -> Value {
    let mut fields = node.as_object().unwrap().clone();
    fields.remove("history");
    fields.remove("historyTotal");
    fields.remove("hasContentHistory");
    fields.insert(
        "deleted".into(),
        json!(node["deleted"].as_bool().unwrap_or(false)),
    );
    Value::Object(fields)
}

fn node_changed(
    database: &Connection,
    identifier: &str,
    node: &Value,
    prepend: bool,
) -> Result<bool> {
    let previous = load_filtered(database, Some(identifier), false)?.state;
    let previous = previous
        .as_ref()
        .and_then(|state| state["nodes"].get(identifier));
    let Some(previous) = previous else {
        return Ok(true);
    };
    if comparable_node(previous) != comparable_node(node) {
        return Ok(true);
    }
    if prepend {
        return Ok(!node["history"].as_array().unwrap().is_empty());
    }
    Ok(read_history(database, identifier)? != node["history"])
}

fn commit_full_patch(
    database: &Connection,
    patch: &WorkspacePatch,
    expected_epoch: u64,
) -> Result<u64> {
    let previous = load(database)?;
    let mut state = previous
        .state
        .clone()
        .unwrap_or_else(|| json!({"nodes": {}}));
    let nodes = state["nodes"].as_object_mut().ok_or("节点无效")?;
    for identifier in &patch.removed {
        nodes.remove(identifier);
    }
    for (identifier, node) in &patch.nodes {
        let mut node = node.clone();
        if patch.history_prepend.contains(identifier) {
            let old_history = nodes
                .get(identifier)
                .and_then(|node| node["history"].as_array());
            if let Some(old_history) = old_history {
                node["history"]
                    .as_array_mut()
                    .ok_or("历史版本无效")?
                    .extend(old_history.clone());
            }
        }
        nodes.insert(identifier.clone(), node);
    }
    let nodes = state["nodes"].take();
    state = Value::Object(patch.settings.clone());
    state["format"] = json!("zhiyan-prototype-v1");
    state["nodes"] = nodes;
    commit_snapshot(database, &state, &previous, expected_epoch)
}

fn commit_nodes(
    database: &Connection,
    patch: &WorkspacePatch,
    epoch: u64,
    old_settings: &Value,
) -> Result<u64> {
    if !patch.removed.is_empty() {
        return commit_full_patch(database, patch, epoch);
    }
    let mut nodes = metadata(database, patch)?;
    let current_count: usize = database
        .query_row("SELECT COUNT(*) FROM nodes", [], |row| row.get(0))
        .map_err(err)?;
    let added = patch
        .nodes
        .keys()
        .filter(|identifier| !nodes.contains_key(*identifier))
        .count();
    if current_count + added > 100_000 {
        return Err("节点数量超出限制".into());
    }
    let changed_type = patch.nodes.iter().any(|(identifier, node)| {
        nodes
            .get(identifier)
            .is_some_and(|previous| previous["type"] != node["type"])
    });
    // 删除和类型转换会影响现有引用，继续使用完整恢复校验；日常正文更新只校验变更页。
    if changed_type {
        return commit_full_patch(database, patch, epoch);
    }
    nodes.extend(
        patch
            .nodes
            .iter()
            .map(|(identifier, node)| (identifier.clone(), node.clone())),
    );
    crate::validation::validate_patch(
        &Value::Object(patch.settings.clone()),
        &nodes,
        &patch.nodes,
    )?;
    let mut changed = Vec::new();
    for (identifier, node) in &patch.nodes {
        let prepend = patch.history_prepend.contains(identifier);
        if !node_changed(database, identifier, node, prepend)? {
            continue;
        }
        if prepend {
            write_node_fields(database, identifier, node)?;
            prepend_history(database, identifier, node["history"].as_array().unwrap())?;
        } else {
            write_node(database, identifier, node)?;
        }
        changed.push((identifier, node));
    }
    for (identifier, _) in &changed {
        database
            .execute("DELETE FROM securities WHERE company_id=?1", [identifier])
            .map_err(err)?;
    }
    for (identifier, node) in &changed {
        crate::projection::node(database, identifier, node)?;
    }
    if old_settings["customAttrs"] != patch.settings["customAttrs"] {
        crate::projection::properties(database, &Value::Object(patch.settings.clone()))?;
    }
    finish_settings(
        database,
        &patch.settings,
        epoch,
        !changed.is_empty() || old_settings != &Value::Object(patch.settings.clone()),
    )
}

pub(super) fn apply_patch(
    database: &mut Connection,
    mut patch: WorkspacePatch,
    expected_epoch: u64,
) -> Result<CommitResult> {
    patch.settings.remove("nodes");
    patch.settings.remove("format");
    if patch
        .history_prepend
        .iter()
        .any(|identifier| !patch.nodes.contains_key(identifier))
    {
        return Err("历史变更必须属于本次提交页面".into());
    }
    let transaction = database
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(err)?;
    let (epoch, initialized, old_settings) = header(&transaction)?;
    if epoch != expected_epoch {
        return Err("知识库已被其他窗口修改。请重新打开应用。".into());
    }
    for identifier in patch.nodes.keys().chain(patch.removed.iter()) {
        let expected = patch
            .expected_versions
            .get(identifier)
            .and_then(Value::as_u64)
            .ok_or("缺少节点版本")?;
        if expected != node_version(&transaction, identifier)? {
            return Err(format!("页面 {identifier} 已被修改，请重新打开后重试"));
        }
    }
    let next = if initialized && patch.nodes.is_empty() && patch.removed.is_empty() {
        let settings = Value::Object(patch.settings.clone());
        let references = settings_references(&transaction, &settings)?;
        crate::validation::validate_settings(&settings, &references)?;
        if old_settings["customAttrs"] != settings["customAttrs"] {
            crate::projection::properties(&transaction, &settings)?;
        }
        finish_settings(
            &transaction,
            &patch.settings,
            epoch,
            old_settings != settings,
        )?
    } else {
        commit_nodes(&transaction, &patch, epoch, &old_settings)?
    };
    let mut changed_versions = Map::new();
    for identifier in patch.nodes.keys() {
        changed_versions.insert(
            identifier.clone(),
            json!(node_version(&transaction, identifier)?),
        );
    }
    transaction.commit().map_err(err)?;
    Ok(CommitResult {
        epoch: next,
        versions: changed_versions,
    })
}

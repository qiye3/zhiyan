use rusqlite::{params, Connection};
use serde_json::Value;

type Result<T> = std::result::Result<T, String>;
fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

pub fn properties(database: &Connection, settings: &Value) -> Result<()> {
    for attribute in settings["customAttrs"].as_array().into_iter().flatten() {
        database.execute(
            "INSERT INTO property_definitions VALUES (?1,?2,?3,'text') ON CONFLICT(id) DO UPDATE SET label=excluded.label,description=excluded.description WHERE label<>excluded.label OR description<>excluded.description",
            params![attribute[0].as_str(), attribute[1].as_str(), attribute[2].as_str()],
        ).map_err(err)?;
    }
    Ok(())
}

// 兼容 JSON 保留完整未知字段；这些关系表是事务内同步的可查询投影。
pub fn node(database: &Connection, identifier: &str, node: &Value) -> Result<()> {
    for table in ["node_properties", "node_tags", "saved_views"] {
        database
            .execute(
                &format!("DELETE FROM {table} WHERE node_id=?1"),
                [identifier],
            )
            .map_err(err)?;
    }
    database
        .execute(
            "DELETE FROM node_relations WHERE source_id=?1",
            [identifier],
        )
        .map_err(err)?;
    for (property_id, value) in node["props"].as_object().ok_or("属性无效")? {
        database
            .execute(
                "INSERT OR IGNORE INTO property_definitions VALUES (?1,?1,'V1 文本属性','text')",
                [property_id],
            )
            .map_err(err)?;
        database
            .execute(
                "INSERT INTO node_properties VALUES (?1,?2,?3)",
                params![identifier, property_id, value.to_string()],
            )
            .map_err(err)?;
    }
    for tag in node["tags"].as_array().ok_or("标签无效")? {
        database
            .execute("INSERT OR IGNORE INTO tags VALUES (?1)", [tag.as_str()])
            .map_err(err)?;
        database
            .execute(
                "INSERT OR IGNORE INTO node_tags VALUES (?1,?2)",
                params![identifier, tag.as_str()],
            )
            .map_err(err)?;
    }
    for target in node["relations"].as_array().ok_or("关系无效")? {
        database
            .execute(
                "INSERT OR IGNORE INTO node_relations VALUES (?1,?2,'related')",
                params![identifier, target.as_str()],
            )
            .map_err(err)?;
    }
    if let Some(comparison) = node.get("compare").filter(|value| !value.is_null()) {
        database
            .execute(
                "INSERT INTO saved_views VALUES (?1,?2)",
                params![identifier, comparison.to_string()],
            )
            .map_err(err)?;
    }
    if node["type"] == "company" {
        // V1 未记录证券有效期，空字符串表示未知，不能伪造上市日期或正式行业归属。
        let source = serde_json::json!({
            "source": node.get("masterSource"),
            "asOf": node.get("masterAsOf"),
            "validFromUnknown": true,
        });
        database
            .execute(
                "INSERT INTO securities VALUES (?1,?2,'',NULL,?3,?4,?5)",
                params![
                    node["exchange"].as_str(),
                    node["code"].as_str(),
                    identifier,
                    node["board"].as_str(),
                    source.to_string()
                ],
            )
            .map_err(err)?;
    }
    Ok(())
}

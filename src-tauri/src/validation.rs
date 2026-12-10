use serde_json::{Map, Value};
use std::collections::HashSet;

const MODULES: [&str; 10] = [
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
];
const TYPES: [&str; 10] = [
    "module",
    "industry",
    "chain",
    "theme",
    "company",
    "article",
    "note",
    "source",
    "comparison",
    "technology",
];
const STATUSES: [&str; 5] = ["待研究", "初步研究", "深入研究中", "阶段完成", "待复核"];

type Result<T> = std::result::Result<T, String>;

fn valid_id(identifier: &str) -> bool {
    !identifier.is_empty()
        && identifier.len() <= 160
        && identifier
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
        && !matches!(identifier, "__proto__" | "constructor" | "prototype")
}

fn text<'a>(value: &'a Value, key: &str) -> Result<&'a str> {
    value
        .get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("缺少文本字段 {key}"))
}

fn array<'a>(value: &'a Value, key: &str) -> Result<&'a Vec<Value>> {
    value
        .get(key)
        .and_then(Value::as_array)
        .ok_or_else(|| format!("缺少列表字段 {key}"))
}

fn valid_props(value: &Value) -> bool {
    value.as_object().is_some_and(|properties| {
        properties
            .iter()
            .all(|(key, value)| valid_id(key) && value.is_string())
    })
}

fn validate_research(value: &Value) -> Result<()> {
    text(value, "title")?;
    text(value, "body")?;
    if !STATUSES.contains(&text(value, "status")?) || !valid_props(&value["props"]) {
        return Err("研究状态或属性无效".into());
    }
    Ok(())
}

fn validate_company(node: &Value, nodes: &Map<String, Value>) -> Result<(String, String)> {
    let code = text(node, "code")?;
    let exchange = text(node, "exchange")?;
    let industry = text(node, "industry")?;
    text(node, "board")?;
    if code.len() != 6
        || !code.bytes().all(|byte| byte.is_ascii_digit())
        || !matches!(exchange, "SSE" | "SZSE" | "BSE")
        || !nodes
            .get(industry)
            .is_some_and(|industry| industry["type"] == "industry")
    {
        return Err("证券字段无效".into());
    }
    Ok((exchange.to_owned(), code.to_owned()))
}

fn validate_value_chain(value: &Value, nodes: &Map<String, Value>) -> Result<()> {
    let stages = value.as_array().ok_or("产业链结构无效")?;
    for stage in stages {
        if text(stage, "title")?.trim().is_empty() {
            return Err("产业链环节名称不能为空".into());
        }
        text(stage, "description")?;
        let mut linked = HashSet::new();
        for target in array(stage, "links")? {
            let identifier = target.as_str().ok_or("产业链关联条目无效")?;
            if !nodes.contains_key(identifier) || !linked.insert(identifier) {
                return Err("产业链关联条目无效".into());
            }
        }
    }
    Ok(())
}

fn validate_node(identifier: &str, node: &Value, nodes: &Map<String, Value>) -> Result<()> {
    if !valid_id(identifier)
        || text(node, "id")? != identifier
        || text(node, "title")?.trim().is_empty()
        || !TYPES.contains(&text(node, "type")?)
    {
        return Err("节点字段无效".into());
    }
    validate_research(node)?;
    if let Some(chain) = node.get("valueChain") {
        validate_value_chain(chain, nodes)?;
    }
    let parent = node.get("parent").ok_or("缺少上级节点字段")?;
    if !parent.is_null()
        && !parent
            .as_str()
            .is_some_and(|parent| nodes.contains_key(parent))
    {
        return Err("上级节点不存在".into());
    }
    if !array(node, "tags")?.iter().all(Value::is_string)
        || !array(node, "relations")?
            .iter()
            .all(|relation| relation.as_str().is_some_and(|id| nodes.contains_key(id)))
        || node
            .get("deleted")
            .is_some_and(|deleted| !deleted.is_boolean())
    {
        return Err("标签、关系或回收站标记无效".into());
    }
    let mut related = HashSet::new();
    for relation in array(node, "relations")? {
        if !related.insert(relation.as_str().ok_or("关系无效")?) {
            return Err("重复知识关联".into());
        }
    }
    for revision in array(node, "history")? {
        text(revision, "at")?;
        text(revision, "reason")?;
        validate_research(revision)?;
        if let Some(chain) = revision.get("valueChain").filter(|value| !value.is_null()) {
            validate_value_chain(chain, nodes)?;
        }
    }
    if let Some(comparison) = node
        .get("compare")
        .filter(|comparison| !comparison.is_null())
    {
        if !array(comparison, "members")?.iter().all(|member| {
            member
                .as_str()
                .and_then(|id| nodes.get(id))
                .is_some_and(|node| node["type"] == "company")
        }) || !array(comparison, "fields")?
            .iter()
            .all(|field| field.as_str().is_some_and(valid_id))
        {
            return Err("对比视图无效".into());
        }
    }
    Ok(())
}

pub fn validate(snapshot: &Value) -> Result<()> {
    if snapshot["format"] != "zhiyan-prototype-v1" {
        return Err("不支持的知识库格式".into());
    }
    let nodes = snapshot["nodes"].as_object().ok_or("节点必须为对象")?;
    if nodes.len() > 100_000 {
        return Err("节点数量超出限制".into());
    }
    let mut securities = HashSet::new();
    for (identifier, node) in nodes {
        validate_node(identifier, node, nodes)?;
        if node["type"] == "company" && !securities.insert(validate_company(node, nodes)?) {
            return Err("重复证券".into());
        }
    }
    for module in MODULES {
        let node = nodes
            .get(module)
            .ok_or_else(|| format!("缺少基础模块：{module}"))?;
        if node["type"] != "module" || !node["parent"].is_null() {
            return Err(format!("基础模块无效：{module}"));
        }
    }
    for identifier in nodes.keys() {
        let mut visited = HashSet::new();
        let mut cursor = Some(identifier.as_str());
        while let Some(identifier) = cursor {
            if !visited.insert(identifier) {
                return Err("目录存在循环".into());
            }
            cursor = nodes[identifier]["parent"].as_str();
        }
    }
    validate_settings(snapshot, nodes)?;
    Ok(())
}

pub fn validate_settings(snapshot: &Value, nodes: &Map<String, Value>) -> Result<()> {
    if let Some(zoom) = snapshot.get("uiZoom") {
        let valid = zoom
            .as_u64()
            .is_some_and(|zoom| (70..=200).contains(&zoom) && zoom % 10 == 0);
        if !valid {
            return Err("界面缩放比例无效".into());
        }
    }
    if let Some(themes) = snapshot.get("highlightThemes") {
        for mode in ["light", "dark"] {
            let palette = &themes[mode];
            let valid_color = |color: &Value| {
                color
                    .as_str()
                    .and_then(|color| color.strip_prefix('#'))
                    .is_some_and(|digits| {
                        digits.len() == 6 && digits.bytes().all(|byte| byte.is_ascii_hexdigit())
                    })
            };
            if !valid_color(&palette["background"])
                || (palette["text"] != "auto" && !valid_color(&palette["text"]))
            {
                return Err("深浅色高亮配置无效".into());
            }
        }
    }
    if let Some(color) = snapshot.get("highlightTextColor") {
        let valid = color.as_str().is_some_and(|color| {
            color == "auto"
                || color.strip_prefix('#').is_some_and(|digits| {
                    digits.len() == 6 && digits.bytes().all(|byte| byte.is_ascii_hexdigit())
                })
        });
        if !valid {
            return Err("高亮文字颜色无效".into());
        }
    }
    for (field, message) in [
        ("themeColor", "主题色无效"),
        ("highlightColor", "高亮颜色无效"),
    ] {
        let Some(color) = snapshot.get(field) else {
            continue;
        };
        let valid = color
            .as_str()
            .and_then(|color| color.strip_prefix('#'))
            .is_some_and(|digits| {
                digits.len() == 6 && digits.bytes().all(|byte| byte.is_ascii_hexdigit())
            });
        if !valid {
            return Err(message.into());
        }
    }

    if !snapshot["dark"].is_boolean()
        || !array(snapshot, "fav")?
            .iter()
            .all(|favorite| favorite.as_str().is_some_and(|id| nodes.contains_key(id)))
    {
        return Err("知识库设置无效".into());
    }
    for attribute in array(snapshot, "customAttrs")? {
        let fields = attribute.as_array().ok_or("自定义属性无效")?;
        if fields.len() != 3
            || !fields[0].as_str().is_some_and(valid_id)
            || !fields[1].is_string()
            || !fields[2].is_string()
        {
            return Err("自定义属性无效".into());
        }
    }
    Ok(())
}

pub fn validate_patch(
    settings: &Value,
    nodes: &Map<String, Value>,
    changed: &Map<String, Value>,
) -> Result<()> {
    validate_settings(settings, nodes)?;
    for (identifier, node) in changed {
        validate_node(identifier, node, nodes)?;
        if node["type"] == "company" {
            validate_company(node, nodes)?;
        }
        let mut visited = HashSet::new();
        let mut cursor = Some(identifier.as_str());
        while let Some(identifier) = cursor {
            if !visited.insert(identifier) {
                return Err("目录存在循环".into());
            }
            cursor = nodes[identifier]["parent"].as_str();
        }
    }
    for module in MODULES {
        let node = nodes
            .get(module)
            .ok_or_else(|| format!("缺少基础模块：{module}"))?;
        if node["type"] != "module" || !node["parent"].is_null() {
            return Err(format!("基础模块无效：{module}"));
        }
    }
    Ok(())
}

#[cfg(test)]
mod highlight_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn independent_highlight_colors_validate_before_restore() {
        let mut settings = json!({"dark":false,"fav":[],"customAttrs":[],"highlightThemes":{
            "light":{"background":"#ffe082","text":"#123456"},
            "dark":{"background":"#443322","text":"auto"}
        }});
        validate_settings(&settings, &Map::new()).unwrap();
        settings["highlightThemes"]["dark"]["text"] = json!("red");
        assert!(validate_settings(&settings, &Map::new())
            .unwrap_err()
            .contains("高亮配置无效"));
    }
}

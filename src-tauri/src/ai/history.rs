use rusqlite::{Connection, OptionalExtension};
use serde_json::{json, Value};

pub fn list(database: &Connection, query: &str) -> Result<Value, String> {
    let terms: Vec<String> = query.split_whitespace().map(str::to_lowercase).collect();
    // 只返回短摘要；搜索在 SQLite 内完成，不为打开列表加载所有聊天正文。
    let mut statement = database.prepare(
        "WITH summaries AS (
            SELECT id,title,updated_at,payload_json,
                COALESCE(json_extract(chat.payload_json,'$.draft'),'') AS draft,
                COALESCE(json_extract(chat.payload_json,'$.context.title'),'') AS context_title,
                COALESCE(json_extract(chat.payload_json,'$.context.id'),'') AS context_id,
                COALESCE(json_extract(chat.payload_json,'$.noteIds'),'[]') AS note_ids,
                COALESCE((SELECT group_concat(title,' ') FROM nodes
                    WHERE id=json_extract(chat.payload_json,'$.context.id')
                    OR id IN (SELECT value FROM json_each(chat.payload_json,'$.noteIds'))),'') AS note_titles
            FROM ai_conversations AS chat
        )
        SELECT id,title,updated_at,
            substr(COALESCE(NULLIF(draft,''),
                (SELECT json_extract(value,'$.content') FROM json_each(payload_json,'$.messages')
                    WHERE length(trim(COALESCE(json_extract(value,'$.content'),'')))>0
                    ORDER BY CAST(key AS INTEGER) DESC LIMIT 1),''),1,220),
            context_id,context_title,note_ids,length(trim(draft))>0
        FROM summaries
        WHERE NOT EXISTS (
            SELECT 1 FROM json_each(?1) AS term
            WHERE instr(lower(title),term.value)=0
                AND instr(lower(draft),term.value)=0
                AND instr(lower(context_title || ' ' || note_titles),term.value)=0
                AND NOT EXISTS (SELECT 1 FROM json_each(payload_json,'$.messages') AS message
                    WHERE instr(lower(COALESCE(json_extract(message.value,'$.content'),'') || ' ' || COALESCE(json_extract(message.value,'$.quote.text'),'') || ' ' || COALESCE(json_extract(message.value,'$.quote.title'),'')),term.value)>0)
        )
        ORDER BY updated_at DESC,id"
    ).map_err(|error| error.to_string())?;
    let terms = serde_json::to_string(&terms).map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([terms], |row| {
            let context: String = row.get(4)?;
            let mut note_ids: Vec<String> = serde_json::from_str(&row.get::<_, String>(6)?)
                .map_err(|error| {
                    rusqlite::Error::FromSqlConversionFailure(
                        6,
                        rusqlite::types::Type::Text,
                        Box::new(error),
                    )
                })?;
            if !context.is_empty() && !note_ids.contains(&context) {
                note_ids.insert(0, context);
            }
            Ok(json!({
                "id": row.get::<_, String>(0)?,
                "title": row.get::<_, String>(1)?,
                "updatedAt": row.get::<_, String>(2)?,
                "preview": row.get::<_, String>(3)?,
                "contextTitle": row.get::<_, String>(5)?,
                "noteIds": note_ids,
                "hasDraft": row.get::<_, bool>(7)?,
            }))
        })
        .map_err(|error| error.to_string())?;
    let entries = rows
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    Ok(json!(entries))
}

pub fn save_view(database: &Connection, id: &str, view: &Value) -> Result<(), String> {
    database.execute(
        "UPDATE ai_conversations SET payload_json=json_set(payload_json,'$.view',json(?2)) WHERE id=?1",
        [id, &view.to_string()],
    ).map_err(|error| error.to_string())?;
    Ok(())
}

pub fn read(database: &Connection, id: &str) -> Result<Option<Value>, String> {
    let text: Option<String> = database
        .query_row(
            "SELECT payload_json FROM ai_conversations WHERE id=?1",
            [id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    text.map(|text| serde_json::from_str(&text))
        .transpose()
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> Connection {
        let database = Connection::open_in_memory().unwrap();
        database
            .execute_batch(include_str!("../../migrations/004_ai.sql"))
            .unwrap();
        database
            .execute_batch(
                "CREATE TABLE nodes(id TEXT PRIMARY KEY,title TEXT,payload_json TEXT);
            INSERT INTO nodes VALUES('note','公式与代码','{}');",
            )
            .unwrap();
        let conversation = json!({
            "messages":[{"id":"first","content":"pandas 数据处理","quote":{"title":"原文标题","text":"当时引用的推导"}},{"id":"second","content":"回答正文"}],
            "context":{"id":"note","title":"旧标题"},"noteIds":[],"draft":""
        });
        database
            .execute(
                "INSERT INTO ai_conversations VALUES('chat','研究问题','2026-12-09T12:00:00Z',?1)",
                [conversation.to_string()],
            )
            .unwrap();
        database
    }

    #[test]
    fn history_search_matches_body_note_title_and_multiple_literal_words() {
        let database = fixture();
        let entries = list(&database, "PANDAS 公式").unwrap();
        assert_eq!(entries.as_array().unwrap().len(), 1);
        assert_eq!(entries[0]["preview"], "回答正文");
        assert_eq!(entries[0]["noteIds"], json!(["note"]));
        assert_eq!(list(&database, "%").unwrap(), json!([]));
        assert_eq!(list(&database, "不存在").unwrap(), json!([]));
        assert_eq!(list(&database, "引用的推导").unwrap()[0]["id"], "chat");
    }

    #[test]
    fn reading_position_does_not_reorder_history_or_replace_messages() {
        let database = fixture();
        let before = read(&database, "chat").unwrap().unwrap();
        let view = json!({"anchor":"first","offset":32,"following":false});
        save_view(&database, "chat", &view).unwrap();
        let after = read(&database, "chat").unwrap().unwrap();
        assert_eq!(after["messages"], before["messages"]);
        assert_eq!(after["view"], view);
        assert_eq!(
            list(&database, "").unwrap()[0]["updatedAt"],
            "2026-12-09T12:00:00Z"
        );
        assert!(read(&database, "deleted").unwrap().is_none());
    }
}

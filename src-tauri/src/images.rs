use rusqlite::{params, Connection, OptionalExtension};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_IMAGE_BYTES: usize = 20 * 1024 * 1024;
static IMAGE_SEQUENCE: AtomicU64 = AtomicU64::new(0);

fn image_mime(bytes: &[u8]) -> Result<&'static str, String> {
    if bytes.is_empty() || bytes.len() > MAX_IMAGE_BYTES {
        return Err("图片大小须在 1 字节至 20 MB 之间".into());
    }
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Ok("image/png");
    }
    if bytes.starts_with(b"\xff\xd8\xff") {
        return Ok("image/jpeg");
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Ok("image/gif");
    }
    if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        return Ok("image/webp");
    }
    Err("仅支持 PNG、JPEG、GIF 和 WebP 图片".into())
}

pub fn save(database: &Connection, bytes: &[u8]) -> Result<String, String> {
    let mime = image_mime(bytes)?;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_nanos();
    let sequence = IMAGE_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let identifier = format!("image-{timestamp:x}-{sequence:x}");
    database
        .execute(
            "INSERT INTO image_assets (id,mime,data) VALUES (?1,?2,?3)",
            params![identifier, mime, bytes],
        )
        .map_err(|error| error.to_string())?;
    Ok(format!("zhiyan-image://localhost/{identifier}"))
}

pub fn read(database: &Connection, identifier: &str) -> Result<Option<(String, Vec<u8>)>, String> {
    if identifier.is_empty()
        || identifier.len() > 100
        || !identifier
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
    {
        return Err("图片标识无效".into());
    }
    let image: Option<(String, Vec<u8>)> = database
        .query_row(
            "SELECT mime,data FROM image_assets WHERE id=?1",
            [identifier],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    if let Some((mime, bytes)) = &image {
        if image_mime(bytes)? != mime {
            return Err("图片类型与内容不符".into());
        }
    }
    Ok(image)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn image_storage_backup_restore_and_validation() {
        let directory = tempfile::tempdir().unwrap();
        let database_path = directory.path().join("images.sqlite");
        let mut database = crate::storage::open(&database_path).unwrap();
        let nodes = ["macro", "market", "industry", "chain", "theme", "companies", "method", "cases", "personal", "sources"]
            .into_iter().map(|id| (id.to_owned(), json!({
                "id":id, "title":id, "type":"module", "parent":null, "body":"", "status":"待研究",
                "tags":[], "props":{}, "relations":[], "history":[]
            }))).collect::<serde_json::Map<_, _>>();
        crate::storage::save(&mut database, json!({
            "format":"zhiyan-prototype-v1", "nodes":nodes, "fav":[], "customAttrs":[], "dark":true
        }), 0).unwrap();
        let original = crate::storage::load(&database).unwrap().state.unwrap();
        database
            .execute_batch("DROP TABLE ai_conversations; DROP TABLE ai_settings; DROP TABLE image_assets; PRAGMA user_version=2;")
            .unwrap();
        drop(database);
        let mut database = crate::storage::open(&database_path).unwrap();
        assert_eq!(
            crate::storage::load(&database).unwrap().state.unwrap(),
            original
        );
        let bytes = b"\x89PNG\r\n\x1a\nfixture";
        let reference = save(&database, bytes).unwrap();
        let identifier = reference.rsplit('/').next().unwrap();
        let backup = crate::backup::create(&database, directory.path(), "images-").unwrap();
        let prepared = crate::backup::prepare(&backup).unwrap();
        database.execute("DELETE FROM image_assets", []).unwrap();
        crate::backup::restore(
            &mut database,
            &prepared,
            1,
            &directory.path().join("recovery"),
        )
        .unwrap();
        assert_eq!(
            read(&database, identifier).unwrap(),
            Some(("image/png".into(), bytes.to_vec()))
        );
        drop(database);
        let database = crate::storage::open(&database_path).unwrap();
        assert_eq!(read(&database, identifier).unwrap().unwrap().1, bytes);
        assert!(save(&database, b"<svg onload='bad()'>").is_err());
        assert!(read(&database, "../knowledge.sqlite").is_err());
        assert!(read(&database, "missing").unwrap().is_none());
        database
            .execute("UPDATE image_assets SET mime='text/html'", [])
            .unwrap();
        assert!(read(&database, identifier).is_err());
    }
}

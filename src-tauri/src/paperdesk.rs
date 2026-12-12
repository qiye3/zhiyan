use serde_json::Value;
use std::io::{Read, Write};
use std::os::unix::net::UnixStream;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Emitter, Manager};

#[derive(Default)]
pub struct PendingPage(Mutex<Option<String>>);

fn valid_id(id: &str, limit: usize) -> bool {
    !id.is_empty()
        && id.len() <= limit
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
}

fn page_target(url: &str) -> Option<&str> {
    url.strip_prefix("zhiyan://pages/")
        .filter(|id| valid_id(id, 160))
}

pub fn receive(app: &tauri::AppHandle, url: &str) {
    let Some(id) = page_target(url) else { return };
    let pending = app.state::<PendingPage>();
    if let Ok(mut slot) = pending.0.lock() {
        *slot = Some(id.to_string());
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    let _ = app.emit("paperdesk-page", ());
}

// 前端先监听再取出，避免冷启动丢失目标，或同一事件打开两次。
#[tauri::command]
pub fn take_linked_page(pending: tauri::State<'_, PendingPage>) -> Option<String> {
    pending.0.lock().ok()?.take()
}

fn query(path: &std::path::Path, id: &str) -> Result<Value, String> {
    let mut socket = UnixStream::connect(path).map_err(|_| "请打开 PaperDesk 后刷新")?;
    let timeout = Some(Duration::from_secs(4));
    socket
        .set_read_timeout(timeout)
        .map_err(|e| e.to_string())?;
    socket
        .set_write_timeout(timeout)
        .map_err(|e| e.to_string())?;
    writeln!(socket, "{id}").map_err(|e| e.to_string())?;
    let mut reply = Vec::new();
    socket
        .take(4 * 1024 * 1024)
        .read_to_end(&mut reply)
        .map_err(|_| "PaperDesk 暂未响应")?;
    serde_json::from_slice(&reply).map_err(|_| "无法读取关联练习".into())
}

#[tauri::command]
pub async fn paperdesk_questions(app: tauri::AppHandle, id: String) -> Result<Value, String> {
    if !valid_id(&id, 160) {
        return Err("页面 ID 无效".into());
    }
    let path = app
        .path()
        .data_dir()
        .map_err(|e| e.to_string())?
        .join("paperdesk/workspace/zhiyan.sock");
    tauri::async_runtime::spawn_blocking(move || query(&path, &id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn open_paperdesk(id: Option<String>) -> Result<(), String> {
    let mut command = std::process::Command::new("/usr/bin/open");
    command.args(["-b", "local.paperdesk.app"]);
    if let Some(id) = id {
        if !valid_id(&id, 80) {
            return Err("题目 ID 无效".into());
        }
        command.arg(format!("paperdesk://questions/{id}"));
    }
    if !command.status().map_err(|e| e.to_string())?.success() {
        return Err("无法打开 PaperDesk，请检查是否已安装".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_page_ids() {
        assert_eq!(page_target("zhiyan://pages/term-1"), Some("term-1"));
        for other in [
            "zhiyan://pages/",
            "zhiyan://pages/a/b",
            "zhiyan://pages/id?edit",
            "https://pages/a",
        ] {
            assert_eq!(page_target(other), None);
        }
    }

    #[test]
    fn isolated_lookup() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.sock");
        let listener = std::os::unix::net::UnixListener::bind(&path).unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut id = [0; 5];
            stream.read_exact(&mut id).unwrap();
            assert_eq!(&id, b"term\n");
            stream.write_all(br#"{"questions":[{"id":"q"}]}"#).unwrap();
        });
        assert_eq!(query(&path, "term").unwrap()["questions"][0]["id"], "q");
        server.join().unwrap();
    }
}

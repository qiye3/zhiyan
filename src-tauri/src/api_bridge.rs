use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Mutex};
use std::time::Duration;
use tauri::{Emitter, Manager};

pub struct ApiBridge {
    pending: Mutex<HashMap<String, mpsc::Sender<Value>>>,
    sequence: AtomicU64,
    ready: AtomicBool,
    pub socket_path: PathBuf,
}

impl ApiBridge {
    pub fn new(directory: &Path) -> Self {
        Self {
            pending: Mutex::new(HashMap::new()),
            sequence: AtomicU64::new(1),
            ready: AtomicBool::new(false),
            socket_path: directory.join("knowledge-api.sock"),
        }
    }

    pub fn ready(&self) {
        self.ready.store(true, Ordering::SeqCst);
    }

    pub fn complete(&self, request_id: &str, response: Value) -> Result<(), String> {
        let sender = self
            .pending
            .lock()
            .map_err(|_| "接口队列锁不可用")?
            .remove(request_id);
        if let Some(sender) = sender {
            // 调用方超时或关闭连接时，已完成的保存不再向失效连接发送。
            let _ = sender.send(response);
        }
        Ok(())
    }

    fn request(&self, app: &tauri::AppHandle, request: Value) -> Result<Value, String> {
        if !self.ready.load(Ordering::SeqCst) {
            return Err("知研尚未准备好，请等待知识库打开后重试".into());
        }
        let request_id = self.sequence.fetch_add(1, Ordering::SeqCst).to_string();
        let (sender, receiver) = mpsc::channel();
        self.pending
            .lock()
            .map_err(|_| "接口队列锁不可用")?
            .insert(request_id.clone(), sender);
        // 写入交给打开的工作区，沿用自动保存、版本检查和修改历史。
        let emitted = app.emit(
            "knowledge-api-request",
            json!({
                "requestId": request_id,
                "tool": request["tool"],
                "arguments": request["arguments"],
            }),
        );
        let response = match emitted {
            Ok(()) => receiver.recv_timeout(Duration::from_secs(30)).map_err(|_| {
                "知识库操作尚未返回；请读取目标页确认结果后再重试，避免重复创建".to_owned()
            }),
            Err(error) => Err(error.to_string()),
        };
        self.pending
            .lock()
            .map_err(|_| "接口队列锁不可用")?
            .remove(&request_id);
        response
    }
}

fn serve_connection(app: tauri::AppHandle, mut stream: UnixStream) {
    let response = (|| -> Result<Value, String> {
        stream
            .set_read_timeout(Some(Duration::from_secs(30)))
            .map_err(|error| error.to_string())?;
        stream
            .set_write_timeout(Some(Duration::from_secs(30)))
            .map_err(|error| error.to_string())?;
        let mut line = String::new();
        BufReader::new(&stream)
            .read_line(&mut line)
            .map_err(|error| error.to_string())?;
        let request: Value = serde_json::from_str(&line).map_err(|error| error.to_string())?;
        if !request["tool"].is_string() || !request["arguments"].is_object() {
            return Err("接口需要 tool 和 arguments 对象".into());
        }
        app.state::<ApiBridge>().request(&app, request)
    })();
    let result = response.unwrap_or_else(|error| json!({"error": error}));
    let mut encoded = serde_json::to_vec(&result).expect("JSON Value 必须能够序列化");
    encoded.push(b'\n');
    let _ = stream.write_all(&encoded);
}

pub fn start(app: &tauri::AppHandle) -> Result<(), String> {
    let path = app.state::<ApiBridge>().socket_path.clone();
    if path.exists() {
        if UnixStream::connect(&path).is_ok() {
            return Err("已有知研实例在提供程序接口".into());
        }
        std::fs::remove_file(&path).map_err(|error| error.to_string())?;
    }
    let listener = UnixListener::bind(&path).map_err(|error| error.to_string())?;
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600))
        .map_err(|error| error.to_string())?;
    let handle = app.clone();
    std::thread::spawn(move || {
        for connection in listener.incoming() {
            match connection {
                Ok(stream) => {
                    let connection_handle = handle.clone();
                    std::thread::spawn(move || serve_connection(connection_handle, stream));
                }
                Err(error) => eprintln!("程序接口连接失败：{error}"),
            }
        }
    });
    Ok(())
}

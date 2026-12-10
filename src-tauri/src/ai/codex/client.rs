use super::super::{error, models, AiResult};
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

pub struct Client {
    child: Child,
    input: ChildStdin,
    output: Receiver<AiResult<Value>>,
    reader: Option<JoinHandle<()>>,
    next_id: u64,
}

impl Client {
    pub fn connect(profile: &Value, directory: &Path, cancelled: &AtomicBool) -> AiResult<Self> {
        std::fs::create_dir_all(directory).map_err(error)?;
        let mut command = Command::new(models::codex_path(profile)?);
        command
            .args(["app-server", "--stdio"])
            .current_dir(directory);
        // 登录仍交给 Codex；知识库对话不开放主机执行、插件、钩子或自动发现技能。
        for setting in [
            "model_provider=\"openai\"",
            "features.shell_tool=false",
            "features.apps=false",
            "features.plugins=false",
            "features.hooks=false",
            "features.codex_hooks=false",
            "features.plugin_hooks=false",
            "features.multi_agent=false",
            "features.js_repl=false",
            "features.memories=false",
            "features.skip_host_skill_discovery=true",
            "skills.include_instructions=false",
            "project_doc_max_bytes=0",
            "notify=[]",
        ] {
            command.args(["-c", setting]);
        }
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(error)?;
        let input = child.stdin.take().ok_or("无法连接 Codex 输入")?;
        let output = child.stdout.take().ok_or("无法读取 Codex 回复")?;
        let (sender, receiver) = mpsc::channel();
        let reader = std::thread::spawn(move || {
            for line in BufReader::new(output).lines() {
                let event = line.map_err(error).and_then(|line| {
                    serde_json::from_str(&line).map_err(|_| "Codex 返回了无法识别的协议数据".into())
                });
                if sender.send(event).is_err() {
                    break;
                }
            }
        });
        let mut client = Self {
            child,
            input,
            output: receiver,
            reader: Some(reader),
            next_id: 1,
        };
        client.call(
            "initialize",
            json!({
                "clientInfo": {"name": "zhiyan", "version": env!("CARGO_PKG_VERSION")}
            }),
            cancelled,
        )?;
        client.write(json!({"method": "initialized", "params": {}}))?;
        Ok(client)
    }

    fn write(&mut self, message: Value) -> AiResult<()> {
        writeln!(self.input, "{message}").map_err(error)?;
        self.input.flush().map_err(error)
    }

    pub fn request(&mut self, method: &str, params: Value) -> AiResult<u64> {
        let id = self.next_id;
        self.next_id += 1;
        self.write(json!({"id": id, "method": method, "params": params}))?;
        Ok(id)
    }

    pub fn poll(&mut self) -> AiResult<Option<Value>> {
        let event = match self.output.recv_timeout(Duration::from_millis(100)) {
            Ok(event) => event?,
            Err(RecvTimeoutError::Timeout) => return Ok(None),
            Err(RecvTimeoutError::Disconnected) => {
                return Err("Codex 连接已结束，请重新发送".into())
            }
        };
        if event.get("id").is_some() && event["method"].is_string() {
            self.write(json!({
                "id": event["id"],
                "error": {"code": -32601, "message": "知研未开放此工具或交互请求"}
            }))?;
            return Err("Codex 请求了当前会话未开放的工具".into());
        }
        Ok(Some(event))
    }

    pub fn call(&mut self, method: &str, params: Value, cancelled: &AtomicBool) -> AiResult<Value> {
        let id = self.request(method, params)?;
        let started = Instant::now();
        loop {
            if cancelled.load(Ordering::SeqCst) {
                return Err("生成已停止".into());
            }
            if started.elapsed() > Duration::from_secs(25) {
                return Err(format!("Codex 的 {method} 请求超时，请重试"));
            }
            let Some(event) = self.poll()? else {
                continue;
            };
            if event["id"] == id {
                if let Some(message) = event["error"]["message"].as_str() {
                    return Err(format!("Codex {method}：{message}"));
                }
                return Ok(event["result"].clone());
            }
        }
    }
}

impl Drop for Client {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        if let Some(reader) = self.reader.take() {
            let _ = reader.join();
        }
    }
}

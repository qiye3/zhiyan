mod keychain;
mod protocol;

use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager, State};

type AiResult<T> = Result<T, String>;
type Process = Arc<Mutex<Child>>;

#[derive(Default)]
pub struct Jobs(Mutex<HashMap<String, Job>>);

struct Job {
    process: Option<Process>,
    cancelled: bool,
}

impl Jobs {
    pub fn stop_all(&self) {
        if let Ok(mut jobs) = self.0.lock() {
            for job in jobs.values_mut() {
                job.cancelled = true;
                if let Some(process) = &job.process {
                    if let Ok(mut child) = process.lock() {
                        let _ = child.kill();
                    }
                }
            }
        }
    }
}

fn error(error: impl std::fmt::Display) -> String {
    error.to_string()
}

#[tauri::command]
pub fn ai_load(store: State<'_, crate::Store>) -> AiResult<Value> {
    let database = store.0.lock().map_err(error)?;
    let database = database.as_ref().map_err(Clone::clone)?;
    let config: Option<String> = database
        .query_row(
            "SELECT payload_json FROM ai_settings WHERE singleton=1",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(error)?;
    let mut statement = database
        .prepare("SELECT id,title,updated_at FROM ai_conversations ORDER BY updated_at DESC")
        .map_err(error)?;
    let rows = statement
        .query_map([], |row| {
            Ok(json!({
                "id": row.get::<_, String>(0)?,
                "title": row.get::<_, String>(1)?,
                "updatedAt": row.get::<_, String>(2)?,
            }))
        })
        .map_err(error)?;
    let conversations = rows.collect::<Result<Vec<_>, _>>().map_err(error)?;
    Ok(
        json!({"config": config.map(|text| serde_json::from_str::<Value>(&text)).transpose().map_err(error)?, "conversations":conversations}),
    )
}

#[tauri::command]
pub fn ai_read_conversation(store: State<'_, crate::Store>, id: String) -> AiResult<Value> {
    let database = store.0.lock().map_err(error)?;
    let text: String = database
        .as_ref()
        .map_err(Clone::clone)?
        .query_row(
            "SELECT payload_json FROM ai_conversations WHERE id=?1",
            [&id],
            |row| row.get(0),
        )
        .map_err(error)?;
    serde_json::from_str(&text).map_err(error)
}

#[tauri::command]
pub fn ai_save_conversation(store: State<'_, crate::Store>, conversation: Value) -> AiResult<()> {
    let database = store.0.lock().map_err(error)?;
    let id = conversation["id"].as_str().ok_or("缺少会话编号")?;
    let title = conversation["title"].as_str().ok_or("缺少会话标题")?;
    let updated = conversation["updatedAt"].as_str().ok_or("缺少会话时间")?;
    database.as_ref().map_err(Clone::clone)?.execute(
        "INSERT INTO ai_conversations VALUES(?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET title=excluded.title,updated_at=excluded.updated_at,payload_json=excluded.payload_json",
        params![id,title,updated,conversation.to_string()],
    ).map_err(error)?;
    Ok(())
}

#[tauri::command]
pub fn ai_delete_conversation(store: State<'_, crate::Store>, id: String) -> AiResult<()> {
    let database = store.0.lock().map_err(error)?;
    database
        .as_ref()
        .map_err(Clone::clone)?
        .execute("DELETE FROM ai_conversations WHERE id=?1", [&id])
        .map_err(error)?;
    Ok(())
}

#[tauri::command]
pub async fn ai_save_config(
    app: tauri::AppHandle,
    config: Value,
    secret: Option<String>,
    profile: String,
) -> AiResult<()> {
    tauri::async_runtime::spawn_blocking(move || {
        validate_profile(&profile)?;
        if let Some(secret) = secret {
            keychain::save(&profile, secret.trim())?;
        }
        let store = app.state::<crate::Store>();
        let database = store.0.lock().map_err(error)?;
        database.as_ref().map_err(Clone::clone)?.execute(
            "INSERT INTO ai_settings VALUES(1,?1) ON CONFLICT(singleton) DO UPDATE SET payload_json=excluded.payload_json",
            [config.to_string()],
        ).map_err(error)?;
        Ok(())
    }).await.map_err(error)?
}

fn validate_profile(profile: &str) -> AiResult<()> {
    if ["codex", "deepseek", "openai", "compatible"].contains(&profile) {
        Ok(())
    } else {
        Err("未知 AI 连接".into())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateRequest {
    request_id: String,
    profile: String,
    messages: Value,
    web: bool,
}

#[tauri::command]
pub fn ai_cancel(jobs: State<'_, Jobs>, request_id: String) -> AiResult<()> {
    let mut jobs = jobs.0.lock().map_err(error)?;
    if let Some(job) = jobs.get_mut(&request_id) {
        job.cancelled = true;
        if let Some(process) = &job.process {
            process.lock().map_err(error)?.kill().map_err(error)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn ai_generate(app: tauri::AppHandle, request: GenerateRequest) -> AiResult<Value> {
    {
        let jobs = app.state::<Jobs>();
        let mut jobs = jobs.0.lock().map_err(error)?;
        if jobs.len() >= 2 || jobs.contains_key(&request.request_id) {
            return Err("请等待当前 AI 请求完成".into());
        }
        jobs.insert(
            request.request_id.clone(),
            Job {
                process: None,
                cancelled: false,
            },
        );
    }
    let request_id = request.request_id.clone();
    let worker_app = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || generate(&worker_app, request))
        .await
        .map_err(error);
    app.state::<Jobs>()
        .0
        .lock()
        .map_err(error)?
        .remove(&request_id);
    result?
}

fn generate(app: &tauri::AppHandle, request: GenerateRequest) -> AiResult<Value> {
    validate_profile(&request.profile)?;
    let config = {
        let store = app.state::<crate::Store>();
        let database = store.0.lock().map_err(error)?;
        let text: String = database
            .as_ref()
            .map_err(Clone::clone)?
            .query_row(
                "SELECT payload_json FROM ai_settings WHERE singleton=1",
                [],
                |row| row.get(0),
            )
            .map_err(|_| "请先保存 AI 连接设置".to_owned())?;
        serde_json::from_str::<Value>(&text).map_err(error)?
    };
    let profile = &config["profiles"][&request.profile];
    let (mut child, input) = if request.profile == "codex" {
        codex_process(app, profile, &request)?
    } else {
        api_process(profile, &request)?
    };
    let mut stdin = child.stdin.take().ok_or("无法连接 AI 输入")?;
    let stdout = child.stdout.take().ok_or("无法读取 AI 回答")?;
    let stderr = child.stderr.take().ok_or("无法读取 AI 状态")?;
    let process = Arc::new(Mutex::new(child));
    {
        let jobs = app.state::<Jobs>();
        let mut jobs = jobs.0.lock().map_err(error)?;
        let job = jobs.get_mut(&request.request_id).ok_or("AI 请求已结束")?;
        job.process = Some(process.clone());
        if job.cancelled {
            let mut child = process.lock().map_err(error)?;
            let _ = child.kill();
            let _ = child.wait();
            return Err("生成已停止".into());
        }
    }
    // curl 请求体和密钥只经过 stdin；不进入命令参数、临时文件或日志。
    let write_result = stdin.write_all(input.as_bytes());
    drop(stdin);
    let errors = std::thread::spawn(move || {
        let mut text = String::new();
        for line in BufReader::new(stderr).lines() {
            match line {
                Ok(line) if text.len() < 16384 => {
                    text.push_str(&line);
                    text.push('\n');
                }
                Ok(_) => {}
                Err(_) => break,
            }
        }
        text
    });
    let stream_result = write_result.map_err(error).and_then(|_| {
        read_answer(stdout, &request.profile, |delta| {
            app.emit(
                "ai-stream",
                json!({"requestId":request.request_id,"delta":delta}),
            )
            .map_err(error)
        })
    });
    if stream_result.is_err() {
        let _ = process.lock().map_err(error)?.kill();
    }
    let status = process.lock().map_err(error)?.wait().map_err(error);
    let stderr = errors.join().unwrap_or_default();
    let answer = stream_result?;
    if let Some(error) = answer.error {
        return Err(error);
    }
    if !status?.success() {
        return Err(if stderr.trim().is_empty() {
            "生成已停止".into()
        } else {
            stderr.trim().to_owned()
        });
    }
    if !answer.finished || answer.text.trim().is_empty() {
        return Err("AI 服务未返回完整回答，请检查模型与接口地址".into());
    }
    Ok(json!({"text":answer.text,"sources":answer.sources}))
}

fn read_answer(
    output: impl std::io::Read,
    provider: &str,
    mut on_delta: impl FnMut(String) -> AiResult<()>,
) -> AiResult<protocol::Answer> {
    let mut answer = protocol::Answer::default();
    let mut error_body = String::new();
    for line in BufReader::new(output).lines() {
        let line = line.map_err(error)?;
        let data = if provider == "codex" {
            line.as_str()
        } else if let Some(data) = line.strip_prefix("data:") {
            data.trim()
        } else {
            // HTTP 错误可能是多行 JSON；不要把第一行的左花括号当作损坏的流。
            if (line.trim_start().starts_with('{') || !error_body.is_empty())
                && error_body.len() < 16384
            {
                error_body.push_str(&line);
                error_body.push('\n');
            }
            continue;
        };
        if data.is_empty() || data == "[DONE]" {
            continue;
        }
        let event: Value =
            serde_json::from_str(data).map_err(|_| "AI 服务返回了无法识别的数据".to_owned())?;
        if let Some(delta) = answer.accept(provider, &event) {
            on_delta(delta)?;
        }
    }
    if !error_body.is_empty() {
        let event: Value = serde_json::from_str(&error_body)
            .map_err(|_| "API 接口未返回有效的流式回答".to_owned())?;
        answer.accept(provider, &event);
    }
    Ok(answer)
}

fn codex_process(
    app: &tauri::AppHandle,
    profile: &Value,
    request: &GenerateRequest,
) -> AiResult<(Child, String)> {
    let configured = profile["path"].as_str().unwrap_or("").trim();
    let home_path = PathBuf::from(std::env::var("HOME").map_err(error)?).join(".local/bin/codex");
    let executable = if configured.is_empty() {
        home_path
    } else {
        PathBuf::from(configured)
    };
    if !executable.is_file() {
        return Err(
            "未找到 Codex，请在连接设置中填写可执行文件路径，并在终端运行 codex login".into(),
        );
    }
    let directory = app
        .path()
        .app_data_dir()
        .map_err(error)?
        .join("ai-workspace");
    std::fs::create_dir_all(&directory).map_err(error)?;
    let mut command = Command::new(executable);
    command
        .args([
            "exec",
            "--ignore-user-config",
            "--ephemeral",
            "--skip-git-repo-check",
            "--sandbox",
            "read-only",
            "--json",
            "--color",
            "never",
            "--cd",
        ])
        .arg(directory)
        .args([
            "-c",
            "features.shell_tool=false",
            "-c",
            "mcp_servers={}",
            "-c",
        ])
        .arg(if request.web {
            "web_search=\"live\""
        } else {
            "web_search=\"disabled\""
        });
    if let Some(model) = profile["model"]
        .as_str()
        .filter(|model| !model.trim().is_empty())
    {
        command.args(["--model", model]);
    }
    let messages = request.messages.as_array().ok_or("对话内容无效")?;
    let prompt = messages
        .iter()
        .map(|message| {
            format!(
                "<{}>\n{}\n</{}>",
                message["role"].as_str().unwrap_or("user"),
                message["content"].as_str().unwrap_or(""),
                message["role"].as_str().unwrap_or("user")
            )
        })
        .collect::<Vec<_>>()
        .join("\n\n");
    let child = command
        .arg("-")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(error)?;
    Ok((child, prompt))
}

fn api_process(profile: &Value, request: &GenerateRequest) -> AiResult<(Child, String)> {
    if request.web && request.profile == "compatible" {
        return Err("此兼容连接不提供内置联网搜索，请切换至 Codex、DeepSeek 或 OpenAI".into());
    }
    let endpoint = profile["endpoint"]
        .as_str()
        .ok_or("请填写 API 地址")?
        .trim_end_matches('/');
    let url = tauri::Url::parse(endpoint).map_err(|_| "API 地址无效")?;
    if url.scheme() != "https"
        && !(url.scheme() == "http"
            && ["localhost", "127.0.0.1", "[::1]"].contains(&url.host_str().unwrap_or("")))
    {
        return Err("API 地址需使用 HTTPS，本机服务可使用 HTTP".into());
    }
    let model = profile["model"]
        .as_str()
        .filter(|model| !model.trim().is_empty())
        .ok_or("请填写模型名称")?;
    let secret = keychain::read(&request.profile)?.ok_or("请先在连接设置中保存 API 密钥")?;
    let route = if request.profile == "openai" {
        "responses"
    } else {
        "chat/completions"
    };
    let body = protocol::request_body(&request.profile, model, &request.messages, request.web);
    let input = curl_config(&format!("{endpoint}/{route}"), &secret, &body)?;
    let child = Command::new("/usr/bin/curl")
        .args([
            "--disable",
            "--config",
            "-",
            "--silent",
            "--show-error",
            "--fail-with-body",
            "--no-buffer",
            "--connect-timeout",
            "20",
            "--max-time",
            "600",
            "--proto",
            "=http,https",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(error)?;
    Ok((child, input))
}

fn curl_config(endpoint: &str, secret: &str, body: &Value) -> AiResult<String> {
    Ok(format!(
        "url = {}\nheader = {}\nheader = \"Content-Type: application/json\"\ndata = {}\n",
        serde_json::to_string(endpoint).map_err(error)?,
        serde_json::to_string(&format!("Authorization: Bearer {secret}")).map_err(error)?,
        serde_json::to_string(&body.to_string()).map_err(error)?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn api_stream_parses_multiline_errors_and_deepseek_citations() {
        let response = b"{\n  \"error\": {\"message\": \"Invalid API key\"}\n}\n";
        let answer = read_answer(&response[..], "openai", |_| Ok(())).unwrap();
        assert_eq!(answer.error.as_deref(), Some("Invalid API key"));
        let event = json!({"choices":[{"delta":{"content":"答案","annotations":[{"type":"url_citation","url_citation":{"url":"https://example.com","title":"网页"}}]},"finish_reason":"stop"}]});
        let stream = format!("data: {}\n\ndata: [DONE]\n", event);
        let answer = read_answer(stream.as_bytes(), "deepseek", |_| Ok(())).unwrap();
        assert_eq!(answer.text, "答案");
        assert_eq!(answer.sources[0]["url"], "https://example.com");
        assert!(answer.finished);
    }

    #[test]
    fn curl_stdin_preserves_json_and_keeps_key_out_of_arguments() {
        use std::io::Read;
        use std::net::TcpListener;
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            socket
                .set_read_timeout(Some(std::time::Duration::from_secs(5)))
                .unwrap();
            let mut request = Vec::new();
            let mut block = [0; 4096];
            loop {
                let count = socket.read(&mut block).unwrap();
                request.extend_from_slice(&block[..count]);
                if let Some(header_end) = request.windows(4).position(|part| part == b"\r\n\r\n") {
                    let headers = String::from_utf8_lossy(&request[..header_end]);
                    let length: usize = headers
                        .lines()
                        .find_map(|line| {
                            line.to_lowercase()
                                .strip_prefix("content-length:")
                                .map(|value| value.trim().parse().unwrap())
                        })
                        .unwrap();
                    if request.len() >= header_end + 4 + length {
                        break;
                    }
                }
            }
            socket
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                .unwrap();
            String::from_utf8(request).unwrap()
        });
        let body = json!({"messages":[{"role":"user","content":"公式 \u{005c}\u{005c}alpha\n代码 \"quoted\""}]});
        let config = curl_config(
            &format!("http://{address}/chat/completions"),
            "synthetic-test-key",
            &body,
        )
        .unwrap();
        let mut child = Command::new("/usr/bin/curl")
            .args(["--disable", "--config", "-", "--silent", "--max-time", "5"])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(config.as_bytes())
            .unwrap();
        assert!(child.wait().unwrap().success());
        let request = server.join().unwrap();
        assert!(request.contains("Authorization: Bearer synthetic-test-key"));
        let payload = request.split_once("\r\n\r\n").unwrap().1;
        assert_eq!(serde_json::from_str::<Value>(payload).unwrap(), body);
    }
}

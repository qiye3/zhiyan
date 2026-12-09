use super::{error, keychain, AiResult};
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

pub fn codex_path(profile: &Value) -> AiResult<PathBuf> {
    let configured = profile["path"].as_str().unwrap_or("").trim();
    let path = if configured.is_empty() {
        PathBuf::from(std::env::var("HOME").map_err(error)?).join(".local/bin/codex")
    } else {
        PathBuf::from(configured)
    };
    if !path.is_file() {
        return Err("未找到 Codex，请在连接设置中填写可执行文件路径".into());
    }
    Ok(path)
}

pub fn endpoint(profile: &Value) -> AiResult<String> {
    let endpoint = profile["endpoint"]
        .as_str()
        .ok_or("请填写 API 地址")?
        .trim_end_matches('/');
    let url = tauri::Url::parse(endpoint).map_err(|_| "API 地址无效")?;
    let local = ["localhost", "127.0.0.1", "[::1]"].contains(&url.host_str().unwrap_or(""));
    if url.scheme() != "https" && !(url.scheme() == "http" && local) {
        return Err("API 地址需使用 HTTPS，本机服务可使用 HTTP".into());
    }
    Ok(endpoint.to_owned())
}

pub fn list(provider: &str, profile: &Value) -> AiResult<Value> {
    if provider == "codex" {
        codex_catalog(profile)
    } else {
        api_catalog(provider, profile)
    }
}

fn send(writer: &mut impl Write, value: &Value) -> AiResult<()> {
    writeln!(writer, "{value}").map_err(error)?;
    writer.flush().map_err(error)
}

fn receive(
    receiver: &mpsc::Receiver<AiResult<Value>>,
    id: u64,
    started: Instant,
) -> AiResult<Value> {
    loop {
        let remaining = Duration::from_secs(25).saturating_sub(started.elapsed());
        let message = receiver
            .recv_timeout(remaining)
            .map_err(|_| "获取 Codex 模型列表超时，请重试")??;
        if message["id"] != id {
            continue;
        }
        if let Some(message) = message["error"]["message"].as_str() {
            return Err(message.to_owned());
        }
        return Ok(message["result"].clone());
    }
}

fn codex_catalog(profile: &Value) -> AiResult<Value> {
    let mut child = Command::new(codex_path(profile)?)
        .args([
            "app-server",
            "--stdio",
            "-c",
            "model_provider=\"openai\"",
            "-c",
            "mcp_servers={}",
            "-c",
            "features.shell_tool=false",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(error)?;
    let mut input = child.stdin.take().ok_or("无法连接 Codex 模型目录")?;
    let output = child.stdout.take().ok_or("无法读取 Codex 模型目录")?;
    let (sender, receiver) = mpsc::channel();
    let reader = std::thread::spawn(move || {
        for line in BufReader::new(output).lines() {
            let parsed = line
                .map_err(error)
                .and_then(|line| serde_json::from_str(&line).map_err(error));
            if sender.send(parsed).is_err() {
                break;
            }
        }
    });
    let result = (|| {
        let started = Instant::now();
        send(
            &mut input,
            &json!({"id":1,"method":"initialize","params":{"clientInfo":{"name":"zhiyan","version":env!("CARGO_PKG_VERSION")}}}),
        )?;
        receive(&receiver, 1, started)?;
        send(&mut input, &json!({"method":"initialized","params":{}}))?;
        let mut cursor = Value::Null;
        let mut models = Vec::new();
        let mut request = 2;
        loop {
            send(
                &mut input,
                &json!({"id":request,"method":"model/list","params":{"limit":100,"cursor":cursor}}),
            )?;
            let page = receive(&receiver, request, started)?;
            for model in page["data"].as_array().ok_or("Codex 未返回模型列表")? {
                models.push(codex_model(model)?);
            }
            cursor = page["nextCursor"].clone();
            if cursor.is_null() {
                break;
            }
            request += 1;
        }
        Ok(json!(models))
    })();
    let _ = child.kill();
    let _ = child.wait();
    drop(receiver);
    let _ = reader.join();
    result
}

fn codex_model(model: &Value) -> AiResult<Value> {
    let id = model["model"].as_str().ok_or("Codex 模型编号无效")?;
    let efforts = model["supportedReasoningEfforts"]
        .as_array()
        .ok_or("Codex 未提供思考强度目录")?
        .iter()
        .map(|entry| entry["reasoningEffort"].clone())
        .collect::<Vec<_>>();
    Ok(json!({
        "id":id,"name":model["displayName"],"efforts":efforts,
        "defaultEffort":model["defaultReasoningEffort"],"isDefault":model["isDefault"],
    }))
}

fn api_catalog(provider: &str, profile: &Value) -> AiResult<Value> {
    let endpoint = endpoint(profile)?;
    let secret = keychain::read(provider)?.ok_or("请先在连接设置中保存 API 密钥")?;
    let config = format!(
        "url = {}\nheader = {}\n",
        serde_json::to_string(&format!("{endpoint}/models")).map_err(error)?,
        serde_json::to_string(&format!("Authorization: Bearer {secret}")).map_err(error)?,
    );
    let mut child = Command::new("/usr/bin/curl")
        .args([
            "--disable",
            "--config",
            "-",
            "--silent",
            "--show-error",
            "--fail-with-body",
            "--connect-timeout",
            "10",
            "--max-time",
            "25",
            "--proto",
            "=http,https",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(error)?;
    child
        .stdin
        .take()
        .ok_or("无法连接模型目录")?
        .write_all(config.as_bytes())
        .map_err(error)?;
    let output = child.wait_with_output().map_err(error)?;
    let response: Value = serde_json::from_slice(&output.stdout)
        .map_err(|_| "服务未提供有效的模型列表，可手动添加模型")?;
    if !output.status.success() {
        let message = response["error"]["message"]
            .as_str()
            .unwrap_or("获取模型列表失败，请检查连接设置");
        return Err(message.replace(&secret, "[密钥]"));
    }
    let data = response["data"]
        .as_array()
        .ok_or("服务未提供模型列表，可手动添加模型")?;
    let models = data
        .iter()
        .filter_map(|model| model["id"].as_str())
        .map(|id| json!({"id":id,"name":id,"efforts":[],"isDefault":false}))
        .collect::<Vec<_>>();
    Ok(json!(models))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codex_capabilities_are_taken_from_the_model_catalog() {
        let model = json!({"model":"sample","displayName":"Sample","isDefault":true,
            "supportedReasoningEfforts":[{"reasoningEffort":"high"},{"reasoningEffort":"max"}],
            "defaultReasoningEffort":"high"});
        let normalized = codex_model(&model).unwrap();
        assert_eq!(normalized["efforts"], json!(["high", "max"]));
        assert_eq!(normalized["id"], "sample");
        assert_eq!(normalized["defaultEffort"], "high");
    }
}

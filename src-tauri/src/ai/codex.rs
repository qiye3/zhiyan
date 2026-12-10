use super::{error, models, protocol::Answer, AiResult, GenerateRequest};
use serde_json::{json, Map, Value};
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, Command, Stdio};

pub fn spawn(profile: &Value, directory: &Path, web: bool) -> AiResult<Child> {
    std::fs::create_dir_all(directory).map_err(error)?;
    let mut command = Command::new(models::codex_path(profile)?);
    command
        .args(["app-server", "--stdio"])
        .current_dir(directory);
    // 保留 Codex 自身登录；不启用用户的钩子、插件、主机技能或本机执行工具。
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
    command.args([
        "-c",
        if web {
            "web_search=\"live\""
        } else {
            "web_search=\"disabled\""
        },
    ]);
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(error)
}

fn send(input: &mut impl Write, message: Value) -> AiResult<()> {
    writeln!(input, "{message}").map_err(error)?;
    input.flush().map_err(error)
}

fn isolated_config(config: &Value) -> Value {
    let mut overrides = Map::new();
    // 空表会与用户配置合并，不能关闭已有 MCP；必须逐个显式禁用。
    if let Some(servers) = config["mcp_servers"].as_object() {
        for name in servers.keys() {
            overrides.insert(format!("mcp_servers.{name}.enabled"), json!(false));
        }
    }
    json!(overrides)
}

fn start_thread(
    input: &mut impl Write,
    model: &str,
    directory: &Path,
    config: &Value,
) -> AiResult<()> {
    send(
        input,
        json!({
            "id": 4,
            "method": "thread/start",
            "params": {
                "model": model,
                "modelProvider": "openai",
                "ephemeral": true,
                "approvalPolicy": "never",
                "sandbox": "read-only",
                "cwd": directory,
                "config": config,
                "developerInstructions": "你是知研的研究与写作助手。只使用对话中提供的资料和已启用的网页搜索。不要调用本机工具、读取文件或修改笔记。"
            }
        }),
    )
}

fn prompt(request: &GenerateRequest) -> AiResult<String> {
    let messages = request.messages.as_array().ok_or("对话内容无效")?;
    Ok(messages
        .iter()
        .map(|message| {
            let role = message["role"].as_str().unwrap_or("user");
            let content = message["content"].as_str().unwrap_or("");
            format!("<{role}>\n{content}\n</{role}>")
        })
        .collect::<Vec<_>>()
        .join("\n\n"))
}

#[derive(Default)]
struct CodexReply {
    answer: Answer,
    answer_item_id: Option<String>,
}

impl CodexReply {
    fn accept(&mut self, event: &Value) -> Option<Value> {
        let params = &event["params"];
        let item = &params["item"];
        match event["method"].as_str() {
            Some("turn/started") => Some(json!({"phase":"processing"})),
            Some("item/started") => match item["type"].as_str() {
                Some("reasoning") => Some(json!({"phase":"thinking"})),
                Some("webSearch") => Some(json!({"phase":"searching"})),
                Some("agentMessage") if item["phase"] != "commentary" => {
                    self.answer_item_id = item["id"].as_str().map(str::to_owned);
                    self.answer.text.clear();
                    Some(json!({"phase":"generating","text":""}))
                }
                _ => None,
            },
            Some("item/agentMessage/delta")
                if params["itemId"].as_str() == self.answer_item_id.as_deref() =>
            {
                let delta = params["delta"].as_str()?;
                self.answer.text.push_str(delta);
                Some(json!({"delta":delta,"phase":"generating"}))
            }
            Some("item/completed")
                if item["type"] == "agentMessage" && item["phase"] != "commentary" =>
            {
                self.answer.text = item["text"].as_str().unwrap_or("").to_owned();
                Some(json!({"text":self.answer.text,"phase":"generating"}))
            }
            Some("item/completed") if item["type"] == "webSearch" => {
                Some(json!({"phase":"processing"}))
            }
            Some("error") if params["willRetry"] != true => {
                self.answer.error = Some(
                    params["error"]["message"]
                        .as_str()
                        .unwrap_or("Codex 生成失败")
                        .into(),
                );
                None
            }
            Some("turn/completed") => {
                self.answer.finished = params["turn"]["status"] == "completed";
                if !self.answer.finished && self.answer.error.is_none() {
                    self.answer.error = Some(
                        params["turn"]["error"]["message"]
                            .as_str()
                            .unwrap_or("Codex 生成已停止")
                            .into(),
                    );
                }
                None
            }
            _ => None,
        }
    }
}

pub fn read_answer(
    mut input: impl Write,
    output: impl std::io::Read,
    request: &GenerateRequest,
    model: &str,
    directory: &Path,
    mut on_update: impl FnMut(Value) -> AiResult<()>,
) -> AiResult<Answer> {
    send(
        &mut input,
        json!({
            "id": 1,
            "method": "initialize",
            "params": {
                "clientInfo": {"name": "zhiyan", "version": env!("CARGO_PKG_VERSION")}
            }
        }),
    )?;
    let mut config = Value::Null;
    let mut reply = CodexReply::default();
    for line in BufReader::new(output).lines() {
        let event: Value = serde_json::from_str(&line.map_err(error)?).map_err(error)?;
        if let Some(message) = event["error"]["message"].as_str() {
            return Err(message.to_owned());
        }
        match event["id"].as_u64() {
            Some(1) => {
                send(&mut input, json!({"method":"initialized","params":{}}))?;
                send(
                    &mut input,
                    json!({"id":2,"method":"config/read","params":{"cwd":directory}}),
                )?;
            }
            Some(2) => {
                config = isolated_config(&event["result"]["config"]);
                if model.is_empty() {
                    send(
                        &mut input,
                        json!({"id":3,"method":"model/list","params":{}}),
                    )?;
                } else {
                    start_thread(&mut input, model, directory, &config)?;
                }
            }
            Some(3) => {
                let catalog = event["result"]["data"]
                    .as_array()
                    .ok_or("Codex 未返回模型目录")?;
                let default = catalog
                    .iter()
                    .find(|model| model["isDefault"] == true)
                    .and_then(|model| model["model"].as_str())
                    .ok_or("Codex 未提供默认模型，请选择模型")?;
                start_thread(&mut input, default, directory, &config)?;
            }
            Some(4) => {
                let thread = event["result"]["thread"]["id"]
                    .as_str()
                    .ok_or("无法创建 Codex 会话")?;
                send(
                    &mut input,
                    json!({
                        "id": 5,
                        "method": "turn/start",
                        "params": {
                            "threadId": thread,
                            "effort": request.effort,
                            "input": [{"type": "text", "text": prompt(request)?}]
                        }
                    }),
                )?;
            }
            _ => {}
        }
        // 知研不提供工具审批或交互工具，避免隐藏请求一直等待。
        if event.get("id").is_some() && event["method"].is_string() {
            return Err("Codex 请求了当前对话未开放的工具，请调整问题后重试".into());
        }
        if let Some(update) = reply.accept(&event) {
            on_update(update)?;
        }
        if event["method"] == "turn/completed" {
            break;
        }
    }
    Ok(reply.answer)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn streams_before_completion_and_keeps_commentary_out_of_answer() {
        let mut reply = CodexReply::default();
        reply.accept(&json!({"method":"item/started","params":{"item":{"type":"agentMessage","id":"note","phase":"commentary"}}}));
        assert!(reply.accept(&json!({"method":"item/agentMessage/delta","params":{"itemId":"note","delta":"过程说明"}})).is_none());
        reply.accept(&json!({"method":"item/started","params":{"item":{"type":"agentMessage","id":"answer","phase":"final_answer"}}}));
        let update = reply.accept(&json!({"method":"item/agentMessage/delta","params":{"itemId":"answer","delta":"第一句。"}})).unwrap();
        assert_eq!(update["delta"], "第一句。");
        assert_eq!(reply.answer.text, "第一句。");
        assert!(!reply.answer.finished);
        reply.accept(&json!({"method":"item/completed","params":{"item":{"type":"agentMessage","id":"answer","text":"第一句。第二句。","phase":"final_answer"}}}));
        reply.accept(&json!({"method":"turn/completed","params":{"turn":{"status":"completed"}}}));
        assert_eq!(reply.answer.text, "第一句。第二句。");
        assert!(reply.answer.finished);
        assert_eq!(
            isolated_config(&json!({"mcp_servers":{"private":{"command":"example"}}}))
                ["mcp_servers.private.enabled"],
            false
        );
    }

    #[test]
    fn rpc_uses_selected_model_effort_and_closes_user_mcp_before_starting_turn() {
        let events = [
            json!({"id":1,"result":{}}),
            json!({"id":2,"result":{"config":{"mcp_servers":{"local":{"command":"example"}}}}}),
            json!({"id":4,"result":{"thread":{"id":"thread"}}}),
            json!({"method":"item/started","params":{"item":{"id":"reply","type":"agentMessage","phase":"final_answer"}}}),
            json!({"method":"item/agentMessage/delta","params":{"itemId":"reply","delta":"回答"}}),
            json!({"method":"turn/completed","params":{"turn":{"status":"completed"}}}),
        ];
        let stream = events
            .iter()
            .map(Value::to_string)
            .collect::<Vec<_>>()
            .join("\n");
        let request = GenerateRequest {
            request_id: "test".into(),
            profile: "codex".into(),
            model: Some("selected".into()),
            effort: Some("high".into()),
            messages: json!([{"role":"user","content":"问题"}]),
            web: false,
        };
        let mut input = Vec::new();
        let answer = read_answer(
            &mut input,
            stream.as_bytes(),
            &request,
            "selected",
            Path::new("/tmp"),
            |_| Ok(()),
        )
        .unwrap();
        assert!(answer.finished);
        let calls = String::from_utf8(input)
            .unwrap()
            .lines()
            .map(|line| serde_json::from_str::<Value>(line).unwrap())
            .collect::<Vec<_>>();
        let thread = calls
            .iter()
            .find(|call| call["method"] == "thread/start")
            .unwrap();
        assert_eq!(thread["params"]["model"], "selected");
        assert_eq!(
            thread["params"]["config"]["mcp_servers.local.enabled"],
            false
        );
        let turn = calls
            .iter()
            .find(|call| call["method"] == "turn/start")
            .unwrap();
        assert_eq!(turn["params"]["effort"], "high");
    }
}

use super::super::{protocol::Answer, AiResult};
use super::client::Client;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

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
                Some("contextCompaction") => Some(json!({"phase":"compacting"})),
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
                if params["turn"]["status"] == "interrupted" {
                    self.answer.error = Some("生成已停止".into());
                } else if !self.answer.finished && self.answer.error.is_none() {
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

pub fn generate(
    client: &mut Client,
    thread: &str,
    model: &str,
    effort: Option<&str>,
    prompt: String,
    cancelled: &AtomicBool,
    mut on_update: impl FnMut(Value) -> AiResult<()>,
) -> AiResult<Answer> {
    if cancelled.load(Ordering::SeqCst) {
        return Err("生成已停止".into());
    }
    let start_request = client.request(
        "turn/start",
        json!({
            "threadId": thread,
            "model": model,
            "effort": effort,
            "input": [{"type": "text", "text": prompt}],
        }),
    )?;
    let started = Instant::now();
    let mut turn_id = None;
    let mut interrupt_request = None;
    let mut cancelled_at = None;
    let mut reply = CodexReply::default();
    loop {
        if cancelled.load(Ordering::SeqCst) {
            let cancelled_at = cancelled_at.get_or_insert_with(Instant::now);
            if cancelled_at.elapsed() > Duration::from_secs(5) {
                return Err("Codex 未及时响应停止请求，连接已重置".into());
            }
            if interrupt_request.is_none() {
                if let Some(turn_id) = &turn_id {
                    interrupt_request = Some(client.request(
                        "turn/interrupt",
                        json!({
                            "threadId": thread,
                            "turnId": turn_id,
                        }),
                    )?);
                }
            }
        }
        if started.elapsed() > Duration::from_secs(600) {
            return Err("Codex 生成超时，请重试或缩小资料范围".into());
        }
        let Some(event) = client.poll()? else {
            continue;
        };
        if event["id"] == start_request {
            if let Some(message) = event["error"]["message"].as_str() {
                return Err(message.to_owned());
            }
            turn_id = event["result"]["turn"]["id"].as_str().map(str::to_owned);
        }
        if event["params"]["threadId"]
            .as_str()
            .is_some_and(|id| id != thread)
        {
            continue;
        }
        if event["method"] == "turn/started" {
            turn_id = event["params"]["turn"]["id"].as_str().map(str::to_owned);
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
    fn streamed_text_is_available_before_completion_without_commentary() {
        let mut reply = CodexReply::default();
        reply.accept(&json!({"method":"item/started","params":{"item":{"type":"agentMessage","id":"note","phase":"commentary"}}}));
        assert!(reply.accept(&json!({"method":"item/agentMessage/delta","params":{"itemId":"note","delta":"过程说明"}})).is_none());
        reply.accept(&json!({"method":"item/started","params":{"item":{"type":"agentMessage","id":"answer","phase":"final_answer"}}}));
        let update = reply.accept(&json!({"method":"item/agentMessage/delta","params":{"itemId":"answer","delta":"第一句。"}})).unwrap();
        assert_eq!(update["delta"], "第一句。");
        assert_eq!(reply.answer.text, "第一句。");
        assert!(!reply.answer.finished);
        reply.accept(&json!({"method":"item/completed","params":{"item":{"type":"agentMessage","id":"answer","text":"第一句。第二句。","phase":"final_answer"}}}));
        assert_eq!(reply.answer.text, "第一句。第二句。");
    }
}

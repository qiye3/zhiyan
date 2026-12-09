use serde_json::{json, Value};

#[derive(Default)]
pub struct Answer {
    pub text: String,
    pub sources: Vec<Value>,
    pub error: Option<String>,
    pub finished: bool,
}

impl Answer {
    pub fn accept(&mut self, provider: &str, event: &Value) -> Option<String> {
        if let Some(error) = event.get("error") {
            self.error = Some(
                error["message"]
                    .as_str()
                    .unwrap_or("AI 服务返回错误")
                    .to_owned(),
            );
        }
        match provider {
            "codex" => self.codex(event),
            "openai" => self.responses(event),
            _ => self.chat(event),
        }
    }

    fn append(&mut self, delta: &str) -> Option<String> {
        self.text.push_str(delta);
        Some(delta.to_owned())
    }

    fn chat(&mut self, event: &Value) -> Option<String> {
        let choice = &event["choices"][0];
        if let Some(annotations) = choice["delta"]["annotations"].as_array() {
            for annotation in annotations {
                if annotation["type"] == "url_citation" {
                    self.add_source(&annotation["url_citation"]);
                }
            }
        }
        if choice["finish_reason"].is_string() {
            self.finished = true;
            if choice["finish_reason"] == "length" {
                self.error = Some("回答达到服务长度限制，可继续提问补全".into());
            } else if choice["finish_reason"] == "content_filter" {
                self.error = Some("服务未能返回此回答，请调整问题后重试".into());
            }
        }
        choice["delta"]["content"]
            .as_str()
            .map(str::to_owned)
            .and_then(|delta| self.append(&delta))
    }

    fn responses(&mut self, event: &Value) -> Option<String> {
        match event["type"].as_str() {
            Some("response.output_text.delta") => event["delta"]
                .as_str()
                .map(str::to_owned)
                .and_then(|delta| self.append(&delta)),
            Some("response.output_text.annotation.added") => {
                let annotation = &event["annotation"];
                if annotation["type"] == "url_citation" {
                    self.add_source(annotation);
                }
                None
            }
            Some("response.completed") => {
                self.finished = true;
                if let Some(outputs) = event["response"]["output"].as_array() {
                    for output in outputs {
                        if let Some(content) = output["content"].as_array() {
                            for part in content {
                                if let Some(annotations) = part["annotations"].as_array() {
                                    for annotation in annotations {
                                        if annotation["type"] == "url_citation" {
                                            self.add_source(annotation);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                None
            }
            Some("response.failed" | "response.incomplete") => {
                self.error = Some(
                    event["response"]["error"]["message"]
                        .as_str()
                        .unwrap_or("服务未能完成回答，请重试或减少上下文")
                        .into(),
                );
                None
            }
            _ => None,
        }
    }

    fn add_source(&mut self, citation: &Value) {
        if !self
            .sources
            .iter()
            .any(|source| source["url"] == citation["url"])
        {
            self.sources.push(json!({
                "kind": "web", "url": citation["url"], "title": citation["title"],
            }));
        }
    }

    fn codex(&mut self, event: &Value) -> Option<String> {
        match event["type"].as_str() {
            Some("item.completed") if event["item"]["type"] == "agent_message" => {
                let text = event["item"]["text"].as_str().unwrap_or("");
                // CLI 同时发送过程说明和最终消息；落盘的回答采用最后一条，避免写入研究笔记时混入过程说明。
                self.text = text.to_owned();
                Some(text.to_owned())
            }
            Some("turn.completed") => {
                self.finished = true;
                None
            }
            Some("turn.failed" | "error") => {
                self.error = Some(
                    event["error"]["message"]
                        .as_str()
                        .or_else(|| event["message"].as_str())
                        .unwrap_or("Codex 生成失败")
                        .into(),
                );
                None
            }
            _ => None,
        }
    }
}

pub fn request_body(
    provider: &str,
    model: &str,
    messages: &Value,
    web: bool,
    effort: Option<&str>,
) -> Value {
    let mut body = if provider == "openai" {
        let mut body = json!({"model": model, "input": messages, "stream": true, "store": false});
        if web {
            body["tools"] = json!([{"type":"web_search"}]);
        }
        body
    } else {
        let mut body = json!({"model": model, "messages": messages, "stream": true});
        if provider == "deepseek" && web {
            body["tools"] = json!([{"type":"deepseek_web_search"}, {"type":"deepseek_read_url"}]);
        }
        body
    };
    if let Some(effort) = effort.filter(|effort| !effort.is_empty() && *effort != "default") {
        if provider == "openai" {
            body["reasoning"] = json!({"effort":effort});
        } else {
            body["reasoning_effort"] = json!(effort);
        }
    }
    body
}

pub fn codex_model_arguments(model: &str, effort: Option<&str>) -> Vec<String> {
    let mut arguments = Vec::new();
    if !model.is_empty() {
        arguments.extend(["--model".to_owned(), model.to_owned()]);
    }
    if let Some(effort) = effort.filter(|effort| !effort.is_empty() && *effort != "default") {
        arguments.push("-c".into());
        arguments.push(format!("model_reasoning_effort={}", json!(effort)));
    }
    arguments
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn model_and_effort_reach_the_native_provider_parameters() {
        let messages = json!([{"role":"user","content":"问题"}]);
        let openai = request_body("openai", "selected", &messages, false, Some("high"));
        assert_eq!(openai["model"], "selected");
        assert_eq!(openai["reasoning"]["effort"], "high");
        assert!(openai["reasoning_effort"].is_null());
        let deepseek = request_body("deepseek", "deepseek-flash", &messages, true, Some("none"));
        assert_eq!(deepseek["reasoning_effort"], "none");
        assert!(deepseek["tools"].is_array());
        assert!(request_body("openai", "selected", &messages, false, None)["reasoning"].is_null());
        assert_eq!(
            codex_model_arguments("selected", Some("max")),
            vec![
                "--model",
                "selected",
                "-c",
                "model_reasoning_effort=\"max\""
            ]
        );
        assert!(codex_model_arguments("", None).is_empty());
    }

    #[test]
    fn streams_text_and_deduplicates_web_citations() {
        let mut answer = Answer::default();
        assert_eq!(
            answer.accept(
                "openai",
                &json!({"type":"response.output_text.delta","delta":"公式 $x$"})
            ),
            Some("公式 $x$".into())
        );
        let event = json!({"type":"response.output_text.annotation.added","annotation":{"type":"url_citation","url":"https://example.com","title":"来源"}});
        answer.accept("openai", &event);
        answer.accept("openai", &event);
        assert_eq!(answer.sources.len(), 1);
        answer.accept("openai", &json!({"type":"response.completed"}));
        assert!(answer.finished);
    }

    #[test]
    fn chat_and_codex_preserve_code_and_surface_errors() {
        let mut answer = Answer::default();
        answer.accept(
            "deepseek",
            &json!({"choices":[{"delta":{"content":"```py\na=1\n```"}}]}),
        );
        assert!(answer.text.contains("a=1"));
        answer.accept(
            "deepseek",
            &json!({"choices":[{"delta":{},"finish_reason":"stop"}]}),
        );
        assert!(answer.finished);
        let mut codex = Answer::default();
        codex.accept(
            "codex",
            &json!({"type":"item.completed","item":{"type":"agent_message","text":"回答"}}),
        );
        codex.accept(
            "codex",
            &json!({"type":"item.completed","item":{"type":"agent_message","text":"最终回答"}}),
        );
        assert_eq!(codex.text, "最终回答");
        codex.accept(
            "codex",
            &json!({"type":"turn.failed","error":{"message":"未登录"}}),
        );
        assert_eq!(codex.error.as_deref(), Some("未登录"));
    }

    #[test]
    fn declared_providers_enable_their_own_web_tools() {
        let messages = json!([{"role":"user","content":"test"}]);
        assert!(request_body("openai", "model", &messages, true, None)["tools"].is_array());
        assert!(request_body("deepseek", "model", &messages, false, None)["tools"].is_null());
        assert_eq!(
            request_body("deepseek", "model", &messages, true, None)["tools"][0]["type"],
            "deepseek_web_search"
        );
        assert!(request_body("compatible", "model", &messages, true, None)["tools"].is_null());
    }
}

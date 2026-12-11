use super::*;

#[cfg(target_os = "macos")]
#[test]
fn ai_process_cannot_follow_skill_links_into_protected_folders() {
    let temporary = tempfile::tempdir().unwrap();
    let home = temporary.path().canonicalize().unwrap();
    for folder in ["Desktop", "Documents", "Downloads", "ai-workspace"] {
        std::fs::create_dir(home.join(folder)).unwrap();
        std::fs::write(home.join(folder).join("fixture.txt"), "artificial fixture").unwrap();
    }
    let allowed = protected_command(Path::new("/bin/cat"), &home)
        .arg(home.join("ai-workspace/fixture.txt"))
        .output()
        .unwrap();
    assert!(
        allowed.status.success(),
        "{}",
        String::from_utf8_lossy(&allowed.stderr)
    );
    for folder in ["Desktop", "Documents", "Downloads"] {
        let link = home.join(format!("skill-{folder}"));
        std::os::unix::fs::symlink(home.join(folder), &link).unwrap();
        let denied = protected_command(Path::new("/bin/cat"), &home)
            .arg(link.join("fixture.txt"))
            .output()
            .unwrap();
        assert!(!denied.status.success());
        assert!(denied.stdout.is_empty());
    }
}

fn request(messages: Value) -> GenerateRequest {
    GenerateRequest {
        request_id: "request-1".into(),
        conversation_id: Some("chat".into()),
        parent_message_id: None,
        response_id: Some("reply-1".into()),
        profile: "codex".into(),
        model: None,
        effort: None,
        messages,
        web: false,
    }
}

#[test]
fn instructions_stay_out_of_user_input_and_old_quotes_survive_bootstrap() {
    let request = request(json!([
        {"role":"system","content":"正式系统规则"},
        {"role":"user","content":"引用原文：旧资料"},
        {"role":"assistant","content":"上一轮回答"},
        {"role":"user","content":"继续提问"},
    ]));
    let input = ConversationInput::from_request(&request).unwrap();
    assert_eq!(input.instructions, "正式系统规则");
    assert!(!input.bootstrap().contains("正式系统规则"));
    assert!(input.bootstrap().contains("旧资料"));
    assert_eq!(input.current, "继续提问");
}

#[test]
fn interrupted_or_changed_conversations_do_not_reuse_stale_context() {
    let mut request = request(json!([{ "role":"user", "content":"继续" }]));
    let thread = Thread {
        id: "thread".into(),
        conversation_id: "chat".into(),
        last_response_id: Some("previous".into()),
        instructions: "规则".into(),
        web: false,
    };
    assert!(!thread.continues(&request, "规则"));
    request.parent_message_id = Some("previous".into());
    assert!(thread.continues(&request, "规则"));
    request.web = true;
    assert!(!thread.continues(&request, "规则"));
    request.web = false;
    request.conversation_id = Some("other".into());
    assert!(!thread.continues(&request, "规则"));
    assert_eq!(
        isolated_config(&json!({"mcp_servers":{"private":{"command":"example"}}}))
            ["mcp_servers.private.enabled"],
        false
    );
}

#[test]
fn replay_limits_old_history_by_characters_without_cutting_unicode_or_current_question() {
    let request = request(json!([
        {"role":"user","content":"旧".repeat(HISTORY_CHARACTER_BUDGET + 1)},
        {"role":"assistant","content":"最近回答"},
        {"role":"user","content":"当前问题完整保留"},
    ]));
    let prompt = ConversationInput::from_request(&request)
        .unwrap()
        .bootstrap();
    assert!(prompt.contains("较早的历史因长度限制未附带"));
    assert!(prompt.contains("最近回答"));
    assert!(prompt.ends_with("当前问题完整保留"));
    assert_eq!(prompt.matches('旧').count(), HISTORY_CHARACTER_BUDGET - 4);
}

#[test]
#[ignore = "使用本机已登录 Codex，发送不含私人资料的测试问题"]
fn live_codex_reuses_thread_and_interrupts_without_killing_shared_connection() {
    let directory = tempfile::tempdir().unwrap();
    let sessions = Sessions::default();
    let cancelled = AtomicBool::new(false);
    let profile = json!({});
    let mut request = request(json!([
        {"role":"system","content":"你是协议测试助手。简短回答，不调用任何工具。"},
        {"role":"user","content":"记住测试口令：玉兰。仅回复已记住。"},
    ]));
    let first = sessions
        .generate(&profile, directory.path(), &request, &cancelled, |_| Ok(()))
        .unwrap();
    assert!(first.finished);
    let thread_id = sessions.0.lock().unwrap().as_ref().unwrap().threads[0]
        .id
        .clone();
    request.parent_message_id = request.response_id.clone();
    request.response_id = Some("reply-2".into());
    // 复用成功时仅本轮输入发送给服务器，记忆来自同一条原生线程。
    request.messages = json!([
        {"role":"system","content":"你是协议测试助手。简短回答，不调用任何工具。"},
        {"role":"user","content":"刚才测试口令是什么？仅回复口令。"},
    ]);
    let second = sessions
        .generate(&profile, directory.path(), &request, &cancelled, |_| Ok(()))
        .unwrap();
    assert!(second.text.contains("玉兰"), "{}", second.text);
    assert_eq!(
        sessions.0.lock().unwrap().as_ref().unwrap().threads[0].id,
        thread_id
    );
    request.parent_message_id = request.response_id.clone();
    request.response_id = Some("reply-3".into());
    request.messages[1]["content"] = json!("从 1 写到 1000，每个数字单独一行，不要省略。");
    let stopped = sessions
        .generate(&profile, directory.path(), &request, &cancelled, |update| {
            if update["delta"]
                .as_str()
                .is_some_and(|delta| !delta.is_empty())
            {
                cancelled.store(true, Ordering::SeqCst);
            }
            Ok(())
        })
        .unwrap();
    assert_eq!(stopped.error.as_deref(), Some("生成已停止"));
    assert!(sessions
        .0
        .lock()
        .unwrap()
        .as_ref()
        .unwrap()
        .threads
        .is_empty());
    sessions.clear();
}

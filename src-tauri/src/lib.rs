mod ai;
mod backup;
mod api_bridge;
mod export;
mod images;
#[cfg(target_os = "macos")]
mod menu;
mod paperdesk;
mod projection;
mod storage;
mod validation;

use rusqlite::Connection;
use serde_json::Value;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use tauri::{Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

struct BackupPreview(Mutex<Option<backup::PreparedBackup>>);

struct Store(Mutex<Result<Connection, String>>);
struct ExitPermission {
    guard_ready: AtomicBool,
    confirmed: AtomicBool,
}

#[tauri::command]
fn enable_exit_guard(permission: State<'_, ExitPermission>) {
    permission.guard_ready.store(true, Ordering::SeqCst);
}

#[tauri::command]
fn confirm_exit(app: tauri::AppHandle, permission: State<'_, ExitPermission>) {
    permission.confirmed.store(true, Ordering::SeqCst);
    app.state::<ai::Jobs>().stop_all();
    app.state::<ai::CodexSessions>().clear();
    app.exit(0);
}

#[tauri::command]
fn knowledge_api_ready(bridge: State<'_, api_bridge::ApiBridge>) {
    bridge.ready();
}

#[tauri::command]
fn knowledge_api_response(
    bridge: State<'_, api_bridge::ApiBridge>,
    request_id: String,
    response: Value,
) -> Result<(), String> {
    bridge.complete(&request_id, response)
}

#[tauri::command]
fn knowledge_api_info(app: tauri::AppHandle, bridge: State<'_, api_bridge::ApiBridge>) -> Result<Value, String> {
    let script = app.path().resource_dir().map_err(|error| error.to_string())?.join("mcp/mcp-server.mjs");
    Ok(serde_json::json!({"socketPath": bridge.socket_path, "scriptPath": script}))
}

#[tauri::command]
fn save_image(request: tauri::ipc::Request<'_>, store: State<'_, Store>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("图片需要二进制内容".into());
    };
    let database = store.0.lock().map_err(|_| "数据库锁不可用")?;
    images::save(database.as_ref().map_err(Clone::clone)?, bytes)
}

#[tauri::command]
fn load_workspace(store: State<'_, Store>) -> Result<Value, String> {
    let database = store.0.lock().map_err(|_| "数据库锁不可用")?;
    let database = database.as_ref().map_err(Clone::clone)?;
    let loaded = storage::load_overview(database)?;
    Ok(serde_json::json!({
        "epoch": loaded.epoch,
        "state": loaded.state,
        "versions": storage::versions(database)?,
    }))
}

#[tauri::command]
fn export_workspace(store: State<'_, Store>) -> Result<storage::LoadedWorkspace, String> {
    let database = store.0.lock().map_err(|_| "数据库锁不可用")?;
    storage::load(database.as_ref().map_err(Clone::clone)?)
}

#[tauri::command]
fn save_workspace(
    store: State<'_, Store>,
    snapshot: Value,
    expected_epoch: u64,
) -> Result<u64, String> {
    let mut database = store.0.lock().map_err(|_| "数据库锁不可用")?;
    storage::save(
        database.as_mut().map_err(|error| error.clone())?,
        snapshot,
        expected_epoch,
    )
}

#[tauri::command]
fn read_workspace(store: State<'_, Store>, query: storage::ReadQuery) -> Result<Value, String> {
    let database = store.0.lock().map_err(|_| "数据库锁不可用")?;
    storage::read(database.as_ref().map_err(Clone::clone)?, query)
}

#[tauri::command]
fn commit_workspace(
    store: State<'_, Store>,
    patch: storage::WorkspacePatch,
    expected_epoch: u64,
) -> Result<storage::CommitResult, String> {
    let mut database = store.0.lock().map_err(|_| "数据库锁不可用")?;
    storage::apply_patch(
        database.as_mut().map_err(|error| error.clone())?,
        patch,
        expected_epoch,
    )
}

#[tauri::command]
fn backup_workspace(app: tauri::AppHandle, store: State<'_, Store>) -> Result<String, String> {
    let database = store.0.lock().map_err(|_| "数据库锁不可用")?;
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("backups");
    let backup = backup::create(
        database.as_ref().map_err(Clone::clone)?,
        &directory,
        "knowledge-",
    )?;
    Ok(backup.to_string_lossy().into_owned())
}

#[tauri::command]
async fn preview_database_backup(app: tauri::AppHandle) -> Result<Option<Value>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let selected = app
            .dialog()
            .file()
            .set_directory(
                app.path()
                    .app_data_dir()
                    .map_err(|error| error.to_string())?
                    .join("backups"),
            )
            .add_filter("SQLite 知识库备份", &["sqlite"])
            .blocking_pick_file();
        let Some(selected) = selected else {
            return Ok(None);
        };
        let path = selected.into_path().map_err(|error| error.to_string())?;
        let prepared = backup::prepare(&path)?;
        let response =
            serde_json::json!({"state": prepared.state, "token": prepared.path.to_string_lossy()});
        *app.state::<BackupPreview>()
            .0
            .lock()
            .map_err(|_| "备份锁不可用")? = Some(prepared);
        Ok(Some(response))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
fn restore_database_backup(
    app: tauri::AppHandle,
    store: State<'_, Store>,
    preview: State<'_, BackupPreview>,
    token: String,
    expected_epoch: u64,
) -> Result<storage::RestoredWorkspace, String> {
    let mut database = store.0.lock().map_err(|_| "数据库锁不可用")?;
    let mut preview = preview.0.lock().map_err(|_| "备份锁不可用")?;
    let prepared = preview.as_ref().ok_or("请重新选择数据库备份")?;
    if prepared.path.to_string_lossy() != token {
        return Err("备份预览已过期，请重新选择".into());
    }
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("recovery");
    let result = backup::restore(
        database.as_mut().map_err(|error| error.clone())?,
        prepared,
        expected_epoch,
        &directory,
    )?;
    *preview = None;
    Ok(result)
}

#[tauri::command]
fn restore_workspace(
    app: tauri::AppHandle,
    store: State<'_, Store>,
    snapshot: Value,
    expected_epoch: u64,
) -> Result<storage::RestoredWorkspace, String> {
    let mut database = store.0.lock().map_err(|_| "数据库锁不可用")?;
    let recovery_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("recovery");
    storage::restore(
        database.as_mut().map_err(|error| error.clone())?,
        snapshot,
        expected_epoch,
        &recovery_dir,
    )
}

#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    let url = export::external_url(&url)?;
    open_in_system(&url)
}

#[tauri::command]
fn open_backups(app: tauri::AppHandle) -> Result<(), String> {
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("backups");
    std::fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    open_in_system(directory.to_str().ok_or("备份目录编码无效")?)
}

fn open_in_system(target: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let status = std::process::Command::new("/usr/bin/open")
            .arg("--")
            .arg(target)
            .status()
            .map_err(|error| error.to_string())?;
        if status.success() {
            return Ok(());
        }
        Err("系统无法打开所选目标".into())
    }
    #[cfg(not(target_os = "macos"))]
    Err(format!("当前平台暂不支持系统打开：{target}"))
}

#[tauri::command]
async fn export_file(app: tauri::AppHandle, file: String, text: String) -> Result<bool, String> {
    let extension = export::validate_filename(&file)?.to_owned();
    let protected_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    // 路径只来自原生保存对话框，不接受 WebView 传入的文件目标。
    tauri::async_runtime::spawn_blocking(move || {
        let selected = app
            .dialog()
            .file()
            .set_file_name(file)
            .add_filter("知识库文件", &[&extension])
            .blocking_save_file();
        let Some(selected) = selected else {
            return Ok(false);
        };
        let path = selected.into_path().map_err(|error| error.to_string())?;
        export::write_selected_file(&path, &text, &protected_dir)?;
        Ok(true)
    })
    .await
    .map_err(|error| error.to_string())?
}

pub fn run() {
    let app = tauri::Builder::default()
        .manage(paperdesk::PendingPage::default())
        .plugin(tauri_plugin_dialog::init())
        .register_uri_scheme_protocol("zhiyan-image", |context, request| {
            let result = (|| -> Result<_, String> {
                let store = context.app_handle().state::<Store>();
                let database = store.0.lock().map_err(|_| "数据库锁不可用")?;
                images::read(database.as_ref().map_err(Clone::clone)?, request.uri().path().trim_start_matches('/'))?
                    .ok_or_else(|| "图片不存在".to_owned())
            })();
            match result {
                Ok((mime, bytes)) => tauri::http::Response::builder()
                    .header("Content-Type", mime)
                    .header("Cache-Control", "public, max-age=31536000, immutable")
                    .header("X-Content-Type-Options", "nosniff")
                    .body(bytes).unwrap(),
                Err(_) => tauri::http::Response::builder().status(404).body(Vec::new()).unwrap(),
            }
        })
        .setup(|app| {
            let directory = app.path().app_data_dir()?;
            let database = std::fs::create_dir_all(&directory)
                .map_err(|error| error.to_string())
                .and_then(|_| storage::open(&directory.join("knowledge.sqlite")));
            // 数据库无法打开时仍保留窗口，由前端显示错误与重新打开入口。
            app.manage(Store(Mutex::new(database)));
            app.manage(api_bridge::ApiBridge::new(&directory));
            if let Err(error) = api_bridge::start(app.handle()) {
                eprintln!("无法启动知研程序接口：{error}");
            }
            app.manage(ai::Jobs::default());
            app.manage(ai::CodexSessions::default());
            app.manage(BackupPreview(Mutex::new(None)));
            app.manage(ExitPermission {
                guard_ready: AtomicBool::new(false),
                confirmed: AtomicBool::new(false),
            });
            #[cfg(target_os = "macos")]
            menu::install(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            ai::ai_load,
            ai::ai_list_models,
            ai::ai_list_conversations,
            ai::ai_save_view,
            ai::ai_read_conversation,
            ai::ai_save_conversation,
            ai::ai_delete_conversation,
            ai::ai_save_config,
            ai::ai_generate,
            ai::ai_cancel,
            knowledge_api_ready,
            knowledge_api_response,
            knowledge_api_info,
            load_workspace,
            save_image,
            export_workspace,
            save_workspace,
            commit_workspace,
            read_workspace,
            backup_workspace,
            preview_database_backup,
            restore_database_backup,
            restore_workspace,
            export_file,
            open_external,
            paperdesk::paperdesk_questions,
            paperdesk::open_paperdesk,
            paperdesk::take_linked_page,
            open_backups,
            confirm_exit,
            enable_exit_guard
        ])
        .build(tauri::generate_context!())
        .expect("无法启动知研应用");
    app.run(|app, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = &event {
            for url in urls {
                paperdesk::receive(app, url.as_str());
            }
        }
        if let tauri::RunEvent::ExitRequested { api, .. } = event {
            let permission = app.state::<ExitPermission>();
            if permission.guard_ready.load(Ordering::SeqCst)
                && !permission.confirmed.load(Ordering::SeqCst)
            {
                api.prevent_exit();
                // 菜单退出与 ⌘Q 也必须让编辑器检查草稿和待提交写入。
                if let Err(error) = app.emit("workspace-exit-requested", ()) {
                    eprintln!("无法通知窗口检查未保存内容：{error}");
                }
            }
        }
    });
}

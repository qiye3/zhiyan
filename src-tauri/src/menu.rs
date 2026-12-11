use crate::ExitPermission;
use std::sync::atomic::Ordering;
use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{App, Emitter, Manager};

pub fn install(app: &App) -> tauri::Result<()> {
    let handle = app.handle();
    let menu = Menu::default(handle)?;
    // macOS 的预定义 Quit 直接执行 terminate:，不会经过 Tauri 的 ExitRequested。
    // 用带同一快捷键的普通菜单项，让 WebView 先检查未保存状态。
    let quit = MenuItem::with_id(
        handle,
        "request-exit",
        "退出知研",
        true,
        Some("CmdOrCtrl+Q"),
    )?;
    let authorship = AboutMetadata {
        authors: Some(vec!["Qiye".into()]),
        copyright: Some("Copyright © 2026 Qiye. All rights reserved.".into()),
        website: Some("https://github.com/qiye3/zhiyan".into()),
        credits: Some("原创作者：Qiye\n原创标识：ZHIYAN-QIYE-ORIGINAL\n源项目：https://github.com/qiye3/zhiyan".into()),
        ..Default::default()
    };
    let application = Submenu::with_items(
        handle,
        "知研",
        true,
        &[
            &PredefinedMenuItem::about(handle, Some("关于知研"), Some(authorship))?,
            &PredefinedMenuItem::separator(handle)?,
            &PredefinedMenuItem::services(handle, None)?,
            &PredefinedMenuItem::separator(handle)?,
            &PredefinedMenuItem::hide(handle, None)?,
            &PredefinedMenuItem::hide_others(handle, None)?,
            &PredefinedMenuItem::separator(handle)?,
            &quit,
        ],
    )?;
    menu.remove_at(0)?;
    menu.insert(&application, 0)?;
    let close_tab =
        MenuItem::with_id(handle, "close-tab", "关闭标签页", true, Some("CmdOrCtrl+W"))?;
    let close_window = MenuItem::with_id(
        handle,
        "close-main-window",
        "关闭窗口",
        true,
        Some("CmdOrCtrl+Shift+W"),
    )?;
    let file_menu = Submenu::with_items(handle, "文件", true, &[&close_tab, &close_window])?;
    menu.remove_at(1)?;
    menu.insert(&file_menu, 1)?;
    let zoom_in = MenuItem::with_id(handle, "zoom-in", "放大", true, Some("CmdOrCtrl+="))?;
    let zoom_out = MenuItem::with_id(handle, "zoom-out", "缩小", true, Some("CmdOrCtrl+-"))?;
    let zoom_reset =
        MenuItem::with_id(handle, "zoom-reset", "实际大小", true, Some("CmdOrCtrl+0"))?;
    let view_menu = Submenu::with_items(
        handle,
        "显示",
        true,
        &[
            &zoom_in,
            &zoom_out,
            &zoom_reset,
            &PredefinedMenuItem::separator(handle)?,
            &PredefinedMenuItem::fullscreen(handle, None)?,
        ],
    )?;
    menu.remove_at(3)?;
    menu.insert(&view_menu, 3)?;
    // 默认 Window 菜单也绑定了 ⌘W，必须一并替换，避免绕过标签关闭逻辑。
    let window_close = MenuItem::with_id(handle, "window-close", "关闭窗口", true, None::<&str>)?;
    // ⌘M 留给编辑器的数学环境切换，最小化仍可从窗口菜单执行。
    let minimize = MenuItem::with_id(handle, "minimize-window", "最小化", true, None::<&str>)?;
    let window_menu = Submenu::with_items(
        handle,
        "窗口",
        true,
        &[
            &minimize,
            &PredefinedMenuItem::maximize(handle, None)?,
            &window_close,
        ],
    )?;
    menu.remove_at(4)?;
    menu.insert(&window_menu, 4)?;
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        let zoom_action = match event.id().as_ref() {
            "zoom-in" => Some("in"),
            "zoom-out" => Some("out"),
            "zoom-reset" => Some("reset"),
            _ => None,
        };
        if let Some(action) = zoom_action {
            if let Err(error) = app.emit("workspace-ui-zoom", action) {
                eprintln!("无法调整界面缩放：{error}");
            }
        } else if event.id().as_ref() == "minimize-window" {
            if let Some(window) = app.get_webview_window("main") {
                if let Err(error) = window.minimize() {
                    eprintln!("无法最小化窗口：{error}");
                }
            }
        } else if event.id().as_ref() == "close-tab" {
            if let Err(error) = app.emit("workspace-close-tab", ()) {
                eprintln!("无法关闭标签页：{error}");
            }
        } else if matches!(
            event.id().as_ref(),
            "request-exit" | "close-main-window" | "window-close"
        ) {
            if app
                .state::<ExitPermission>()
                .guard_ready
                .load(Ordering::SeqCst)
            {
                if let Err(error) = app.emit("workspace-exit-requested", ()) {
                    eprintln!("无法通知窗口检查未保存内容：{error}");
                }
            } else {
                app.exit(0);
            }
        }
    });
    Ok(())
}

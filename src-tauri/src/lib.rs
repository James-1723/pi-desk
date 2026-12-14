pub mod claude;
pub mod error;
pub mod explorer;
pub mod pi;
pub mod sessions;
pub mod terminal;

use crate::claude::{
    ClaudePathInfo, ClaudePlanPayload, ClaudeReviewPayload, ClaudeReviewRequest,
    ClaudeRuntimeState, LocalReviewRequest, WorkflowAutoCommitPayload,
    WorkflowPlanFileReadPayload, WorkflowPlanFileWritePayload, WorkflowReviewLogReadPayload,
    WorkflowStepDiffPayload, WorkflowVerifyPayload, CUSTOM_CLAUDE_PATH_KEY,
};
use crate::error::{AppError, AppResult};
use crate::explorer::{FileTreeNode, ReadFilePayload, WorkspaceWatcherState};
use crate::pi::path::{PiPathInfo, CUSTOM_PI_PATH_KEY, SETTINGS_STORE_FILE};
use crate::pi::process::{PiRuntimeState, PiStatusPayload};
use crate::pi::skills::{
    discover_skills, SkillsListPayload, DEFAULT_SKILLS_DIR, SELECTED_SKILLS_KEY, SKILLS_DIR_KEY,
};
use crate::sessions::{SessionDetailPayload, SessionListPayload};
use crate::terminal::{TerminalManager, TerminalSpawnPayload};
use base64::Engine;
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};
use tauri_plugin_store::StoreExt;

fn read_custom_claude_path(app: &AppHandle) -> Option<String> {
    let store = app.store(SETTINGS_STORE_FILE).ok()?;
    store
        .get(CUSTOM_CLAUDE_PATH_KEY)
        .and_then(|v| v.as_str().map(str::to_string))
        .filter(|s| !s.trim().is_empty())
}

fn read_custom_pi_path(app: &AppHandle) -> Option<String> {
    let store = app.store(SETTINGS_STORE_FILE).ok()?;
    store
        .get(CUSTOM_PI_PATH_KEY)
        .and_then(|v| v.as_str().map(str::to_string))
        .filter(|s| !s.trim().is_empty())
}

fn read_skills_dir(app: &AppHandle) -> String {
    app.store(SETTINGS_STORE_FILE)
        .ok()
        .and_then(|store| {
            store
                .get(SKILLS_DIR_KEY)
                .and_then(|v| v.as_str().map(str::to_string))
                .filter(|s| !s.trim().is_empty())
        })
        .unwrap_or_else(|| DEFAULT_SKILLS_DIR.to_string())
}

fn read_selected_skills(app: &AppHandle) -> Option<Vec<String>> {
    let store = app.store(SETTINGS_STORE_FILE).ok()?;
    let val = store.get(SELECTED_SKILLS_KEY)?;
    let arr = val.as_array()?;
    let paths: Vec<String> = arr
        .iter()
        .filter_map(|item| item.as_str().map(str::to_string))
        .collect();
    Some(paths)
}

#[tauri::command]
fn list_skills(app: AppHandle, skills_dir: Option<String>) -> SkillsListPayload {
    let dir = skills_dir
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| read_skills_dir(&app));
    discover_skills(&dir)
}

#[tauri::command]
fn get_default_cwd() -> String {
    if let Ok(home) = std::env::var("HOME") {
        if Path::new(&home).is_dir() {
            return home;
        }
    }
    std::env::current_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| "/".to_string())
}

#[tauri::command]
async fn start_pi(
    app: AppHandle,
    state: State<'_, PiRuntimeState>,
    cwd: String,
    selected_skills: Option<Vec<String>>,
) -> AppResult<PiStatusPayload> {
    let custom_path = read_custom_pi_path(&app);
    let skills = selected_skills.or_else(|| read_selected_skills(&app));
    state.start(&app, cwd, custom_path, skills).await
}

#[tauri::command]
async fn stop_pi(state: State<'_, PiRuntimeState>) -> AppResult<()> {
    state.stop_current().await;
    Ok(())
}

#[tauri::command]
async fn send_pi_command(state: State<'_, PiRuntimeState>, cmd_json: String) -> AppResult<()> {
    state.send_command(&cmd_json).await
}

#[tauri::command]
async fn get_pi_status(
    app: AppHandle,
    state: State<'_, PiRuntimeState>,
) -> AppResult<PiStatusPayload> {
    let custom_path = read_custom_pi_path(&app);
    Ok(state.status(custom_path).await)
}

#[tauri::command]
async fn resolve_pi_path(
    app: AppHandle,
    state: State<'_, PiRuntimeState>,
) -> AppResult<PiPathInfo> {
    let custom_path = read_custom_pi_path(&app);
    Ok(state.get_path_info(custom_path).await)
}

#[tauri::command]
async fn set_custom_pi_path(
    app: AppHandle,
    state: State<'_, PiRuntimeState>,
    path: Option<String>,
) -> AppResult<PiPathInfo> {
    let normalized = path.and_then(|p| {
        let trimmed = p.trim().to_string();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed)
        }
    });

    let store = app
        .store(SETTINGS_STORE_FILE)
        .map_err(|e| AppError::Store(e.to_string()))?;

    match &normalized {
        Some(val) => {
            store.set(CUSTOM_PI_PATH_KEY, serde_json::Value::String(val.clone()));
        }
        None => {
            store.delete(CUSTOM_PI_PATH_KEY);
        }
    }
    store.save().map_err(|e| AppError::Store(e.to_string()))?;

    Ok(state.get_path_info(normalized).await)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EncodedImagePayload {
    #[serde(rename = "type")]
    kind: &'static str,
    data: String,
    mime_type: &'static str,
}

#[tauri::command]
async fn read_file_as_image(path: String) -> AppResult<EncodedImagePayload> {
    let file_path = Path::new(&path);
    let ext = file_path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();

    let mime_type = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => return Err(AppError::UnsupportedImage(path)),
    };

    let bytes = tokio::fs::read(file_path).await?;
    let data = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(EncodedImagePayload {
        kind: "image",
        data,
        mime_type,
    })
}

fn build_native_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let app_submenu = Submenu::with_items(
        app,
        "Luther",
        true,
        &[
            &PredefinedMenuItem::about(app, Some("About Luther"), None)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "open-settings", "Settings...", true, Some("CmdOrCtrl+,"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, Some("Quit Luther"))?,
        ],
    )?;

    let edit_submenu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;

    let view_submenu = Submenu::with_items(
        app,
        "View",
        true,
        &[
            &MenuItem::with_id(
                app,
                "toggle-sidebar",
                "Toggle Primary Sidebar",
                true,
                Some("CmdOrCtrl+B"),
            )?,
            &MenuItem::with_id(
                app,
                "open-explorer",
                "Show Explorer",
                true,
                Some("CmdOrCtrl+Shift+E"),
            )?,
            &MenuItem::with_id(
                app,
                "toggle-secondary-sidebar",
                "Toggle Plan Sidebar",
                true,
                Some("CmdOrCtrl+Alt+B"),
            )?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(
                app,
                "toggle-bottom-panel",
                "Toggle Bottom Panel",
                true,
                Some("CmdOrCtrl+J"),
            )?,
            &MenuItem::with_id(
                app,
                "toggle-terminal",
                "Toggle Terminal",
                true,
                Some("Ctrl+Backquote"),
            )?,
            &MenuItem::with_id(
                app,
                "toggle-logs",
                "Toggle Stderr Log",
                true,
                Some("CmdOrCtrl+L"),
            )?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::fullscreen(app, None)?,
        ],
    )?;

    let window_submenu = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;

    Menu::with_items(
        app,
        &[&app_submenu, &edit_submenu, &view_submenu, &window_submenu],
    )
}

#[tauri::command]
fn list_workspace_tree(cwd: String, show_hidden: Option<bool>) -> AppResult<Vec<FileTreeNode>> {
    explorer::list_workspace_tree(&cwd, show_hidden.unwrap_or(false))
}

#[tauri::command]
async fn get_git_status(cwd: String) -> AppResult<HashMap<String, String>> {
    explorer::get_git_status(&cwd).await
}

#[tauri::command]
async fn read_workspace_file(cwd: String, path: String) -> AppResult<ReadFilePayload> {
    explorer::read_workspace_file(&cwd, &path).await
}

#[tauri::command]
fn reveal_in_finder(path: String) -> AppResult<()> {
    explorer::reveal_in_finder(&path)
}

#[tauri::command]
fn watch_workspace(
    app: AppHandle,
    state: State<'_, WorkspaceWatcherState>,
    cwd: String,
) -> AppResult<()> {
    state.watch(&app, cwd)
}

#[tauri::command]
fn unwatch_workspace(state: State<'_, WorkspaceWatcherState>) -> AppResult<()> {
    state.stop();
    Ok(())
}

#[tauri::command]
async fn list_pi_sessions(cwd: String, scope: Option<String>) -> AppResult<SessionListPayload> {
    tokio::task::spawn_blocking(move || sessions::list_pi_sessions(&cwd, scope.as_deref()))
        .await
        .map_err(|e| AppError::Io(std::io::Error::new(std::io::ErrorKind::Other, e.to_string())))?
}

#[tauri::command]
async fn read_pi_session(path: String) -> AppResult<SessionDetailPayload> {
    tokio::task::spawn_blocking(move || sessions::read_pi_session(&path))
        .await
        .map_err(|e| AppError::Io(std::io::Error::new(std::io::ErrorKind::Other, e.to_string())))?
}

#[tauri::command]
async fn terminal_spawn(
    app: AppHandle,
    terminal_state: State<'_, TerminalManager>,
    pi_state: State<'_, PiRuntimeState>,
    cwd: String,
    cols: Option<u16>,
    rows: Option<u16>,
) -> AppResult<TerminalSpawnPayload> {
    let merged_path = {
        let guard = pi_state.path_cache.lock().await;
        guard.as_ref().map(|cached| cached.merged_path.clone())
    };
    terminal_state.spawn(&app, cwd, cols, rows, merged_path)
}

#[tauri::command]
fn terminal_write(
    terminal_state: State<'_, TerminalManager>,
    id: String,
    data: String,
) -> AppResult<()> {
    terminal_state.write(&id, &data)
}

#[tauri::command]
fn terminal_resize(
    terminal_state: State<'_, TerminalManager>,
    id: String,
    cols: u16,
    rows: u16,
) -> AppResult<()> {
    terminal_state.resize(&id, cols, rows)
}

#[tauri::command]
fn terminal_kill(terminal_state: State<'_, TerminalManager>, id: String) -> AppResult<()> {
    terminal_state.kill(&id)
}

#[tauri::command]
fn terminal_kill_all(terminal_state: State<'_, TerminalManager>) -> AppResult<()> {
    terminal_state.kill_all();
    Ok(())
}

async fn get_merged_path(app: &AppHandle, pi_state: &PiRuntimeState) -> String {
    let custom_pi = read_custom_pi_path(app);
    let resolved = pi_state.ensure_path_resolved(custom_pi).await;
    resolved.merged_path
}

#[tauri::command]
async fn resolve_claude_path(
    app: AppHandle,
    pi_state: State<'_, PiRuntimeState>,
) -> AppResult<ClaudePathInfo> {
    let merged_path = get_merged_path(&app, &pi_state).await;
    let custom_claude = read_custom_claude_path(&app);
    Ok(claude::resolve_claude_path_info_async(merged_path, custom_claude).await)
}

#[tauri::command]
async fn set_custom_claude_path(
    app: AppHandle,
    pi_state: State<'_, PiRuntimeState>,
    path: Option<String>,
) -> AppResult<ClaudePathInfo> {
    let normalized = path.and_then(|p| {
        let trimmed = p.trim().to_string();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed)
        }
    });

    let store = app
        .store(SETTINGS_STORE_FILE)
        .map_err(|e| AppError::Store(e.to_string()))?;

    match &normalized {
        Some(val) => {
            store.set(
                CUSTOM_CLAUDE_PATH_KEY,
                serde_json::Value::String(val.clone()),
            );
        }
        None => {
            store.delete(CUSTOM_CLAUDE_PATH_KEY);
        }
    }
    store.save().map_err(|e| AppError::Store(e.to_string()))?;

    let merged_path = get_merged_path(&app, &pi_state).await;
    Ok(claude::resolve_claude_path_info_async(merged_path, normalized).await)
}

#[tauri::command]
async fn claude_generate_plan(
    app: AppHandle,
    pi_state: State<'_, PiRuntimeState>,
    claude_state: State<'_, ClaudeRuntimeState>,
    cwd: String,
    goal: String,
    existing_plan_md: Option<String>,
) -> AppResult<ClaudePlanPayload> {
    let merged_path = get_merged_path(&app, &pi_state).await;
    let custom_claude = read_custom_claude_path(&app);
    claude::generate_plan(
        &claude_state,
        &merged_path,
        custom_claude.as_deref(),
        &cwd,
        &goal,
        existing_plan_md.as_deref(),
    )
    .await
}

#[tauri::command]
async fn claude_review_step(
    app: AppHandle,
    pi_state: State<'_, PiRuntimeState>,
    claude_state: State<'_, ClaudeRuntimeState>,
    request: ClaudeReviewRequest,
) -> AppResult<ClaudeReviewPayload> {
    let merged_path = get_merged_path(&app, &pi_state).await;
    let custom_claude = read_custom_claude_path(&app);
    claude::review_step(
        &claude_state,
        &merged_path,
        custom_claude.as_deref(),
        &request,
    )
    .await
}

#[tauri::command]
async fn workflow_local_review_step(
    claude_state: State<'_, ClaudeRuntimeState>,
    request: LocalReviewRequest,
) -> AppResult<ClaudeReviewPayload> {
    claude_state.run_local_review(&request).await
}

#[tauri::command]
async fn claude_cancel(claude_state: State<'_, ClaudeRuntimeState>) -> AppResult<bool> {
    Ok(claude_state.cancel_active().await)
}

#[tauri::command]
async fn workflow_read_plan(cwd: String) -> AppResult<WorkflowPlanFileReadPayload> {
    claude::read_workspace_plan(&cwd).await
}

#[tauri::command]
async fn workflow_write_plan(
    cwd: String,
    markdown: String,
    plan_json: String,
) -> AppResult<WorkflowPlanFileWritePayload> {
    claude::write_workspace_plan(&cwd, &markdown, &plan_json).await
}

#[tauri::command]
async fn workflow_get_step_diff(cwd: String) -> AppResult<WorkflowStepDiffPayload> {
    claude::get_step_diff(&cwd).await
}

#[tauri::command]
async fn workflow_run_verify(
    app: AppHandle,
    pi_state: State<'_, PiRuntimeState>,
    claude_state: State<'_, ClaudeRuntimeState>,
    cwd: String,
    command: String,
    timeout_secs: Option<u64>,
) -> AppResult<WorkflowVerifyPayload> {
    let merged_path = get_merged_path(&app, &pi_state).await;
    claude_state
        .run_verify_command(&merged_path, &cwd, &command, timeout_secs)
        .await
}

#[tauri::command]
async fn workflow_cancel_verify(claude_state: State<'_, ClaudeRuntimeState>) -> AppResult<bool> {
    Ok(claude_state.cancel_verify().await)
}

#[tauri::command]
async fn workflow_auto_commit_step(
    cwd: String,
    step_id: String,
    step_title: String,
    plan_title: String,
) -> AppResult<WorkflowAutoCommitPayload> {
    claude::auto_commit_step(&cwd, &step_id, &step_title, &plan_title).await
}

#[tauri::command]
async fn workflow_read_review_log(cwd: String) -> AppResult<WorkflowReviewLogReadPayload> {
    claude::read_workspace_review_log(&cwd).await
}

#[tauri::command]
async fn workflow_write_review_log(cwd: String, log_json: String) -> AppResult<String> {
    claude::write_workspace_review_log(&cwd, &log_json).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(PiRuntimeState::new())
        .manage(WorkspaceWatcherState::new())
        .manage(TerminalManager::new())
        .manage(ClaudeRuntimeState::new())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let handle = app.handle().clone();
            let menu = build_native_menu(&handle)?;
            app.set_menu(menu)?;

            // Resolve PATH once on startup in the background and emit pi_not_found if unavailable
            tauri::async_runtime::spawn(async move {
                let custom = read_custom_pi_path(&handle);
                let state = handle.state::<PiRuntimeState>();
                let resolved = state.ensure_path_resolved(custom).await;
                if resolved.resolved_pi.is_none() {
                    let _ = handle.emit("pi_not_found", resolved.to_info());
                }
            });

            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open-settings" => {
                let _ = app.emit("luther-menu-action", "open-settings");
            }
            "toggle-sidebar" => {
                let _ = app.emit("luther-menu-action", "toggle-sidebar");
            }
            "open-explorer" => {
                let _ = app.emit("luther-menu-action", "open-explorer");
            }
            "toggle-bottom-panel" => {
                let _ = app.emit("luther-menu-action", "toggle-bottom-panel");
            }
            "toggle-terminal" => {
                let _ = app.emit("luther-menu-action", "toggle-terminal");
            }
            "toggle-logs" => {
                let _ = app.emit("luther-menu-action", "toggle-logs");
            }
            "toggle-secondary-sidebar" => {
                let _ = app.emit("luther-menu-action", "toggle-secondary-sidebar");
            }
            _ => {}
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } = event {
                let app_handle = window.app_handle().clone();
                let watcher = app_handle.state::<WorkspaceWatcherState>();
                watcher.stop();
                let terminals = app_handle.state::<TerminalManager>();
                terminals.kill_all();
                tauri::async_runtime::block_on(async move {
                    let claude = app_handle.state::<ClaudeRuntimeState>();
                    let _ = claude.cancel_active().await;
                    let state = app_handle.state::<PiRuntimeState>();
                    state.stop_current().await;
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_default_cwd,
            start_pi,
            stop_pi,
            send_pi_command,
            get_pi_status,
            resolve_pi_path,
            set_custom_pi_path,
            list_skills,
            read_file_as_image,
            list_workspace_tree,
            get_git_status,
            read_workspace_file,
            reveal_in_finder,
            watch_workspace,
            unwatch_workspace,
            list_pi_sessions,
            read_pi_session,
            terminal_spawn,
            terminal_write,
            terminal_resize,
            terminal_kill,
            terminal_kill_all,
            resolve_claude_path,
            set_custom_claude_path,
            claude_generate_plan,
            claude_review_step,
            workflow_local_review_step,
            claude_cancel,
            workflow_read_plan,
            workflow_write_plan,
            workflow_get_step_diff,
            workflow_run_verify,
            workflow_cancel_verify,
            workflow_auto_commit_step,
            workflow_read_review_log,
            workflow_write_review_log
        ])
        .build(tauri::generate_context!())
        .expect("error while building Luther Tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::ExitRequested { .. } | RunEvent::Exit = event {
            let handle = app_handle.clone();
            let watcher = handle.state::<WorkspaceWatcherState>();
            watcher.stop();
            let terminals = handle.state::<TerminalManager>();
            terminals.kill_all();
            tauri::async_runtime::block_on(async move {
                let claude = handle.state::<ClaudeRuntimeState>();
                let _ = claude.cancel_active().await;
                let state = handle.state::<PiRuntimeState>();
                state.stop_current().await;
            });
        }
    });
}

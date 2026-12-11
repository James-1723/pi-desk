use crate::error::{AppError, AppResult};
use crate::pi::path::{expand_tilde, is_executable_file};
use base64::Engine;
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

static TERMINAL_SEQ: AtomicU64 = AtomicU64::new(1);

const DEFAULT_COLS: u16 = 80;
const DEFAULT_ROWS: u16 = 24;
const MIN_COLS: u16 = 2;
const MAX_COLS: u16 = 500;
const MIN_ROWS: u16 = 2;
const MAX_ROWS: u16 = 200;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalSpawnPayload {
    pub id: String,
    pub shell: String,
    pub cwd: String,
    pub pid: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalOutputEvent {
    pub id: String,
    pub data_b64: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalExitEvent {
    pub id: String,
    pub code: Option<u32>,
    pub signal: Option<String>,
}

struct TerminalSession {
    master: Arc<Mutex<Option<Box<dyn MasterPty + Send>>>>,
    writer: Arc<Mutex<Option<Box<dyn Write + Send>>>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    closing: Arc<AtomicBool>,
}

impl TerminalSession {
    /// Terminates the PTY child process and closes master/writer handles so the
    /// controlling terminal emits SIGHUP and the reader thread exits cleanly.
    fn terminate(&self) {
        self.closing.store(true, Ordering::SeqCst);

        // Close writer and master PTY fd first so Unix sends SIGHUP to the session foreground group.
        if let Ok(mut guard) = self.writer.lock() {
            let _ = guard.take();
        }
        if let Ok(mut guard) = self.master.lock() {
            let _ = guard.take();
        }
        if let Ok(mut killer) = self.killer.lock() {
            let _ = killer.kill();
        }
    }
}

pub struct TerminalManager {
    sessions: Arc<Mutex<HashMap<String, Arc<TerminalSession>>>>,
}

impl Default for TerminalManager {
    fn default() -> Self {
        Self::new()
    }
}

impl TerminalManager {
    pub fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn spawn(
        &self,
        app: &AppHandle,
        cwd: String,
        cols: Option<u16>,
        rows: Option<u16>,
        merged_path: Option<String>,
    ) -> AppResult<TerminalSpawnPayload> {
        let cwd_path = resolve_cwd(&cwd)?;
        let (shell_path, shell_name, is_login_supported) = resolve_user_shell();

        let mut cmd = CommandBuilder::new(&shell_path);
        if is_login_supported {
            cmd.arg("-l");
        }
        cmd.cwd(&cwd_path);
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        cmd.env("TERM_PROGRAM", "Luther");
        if std::env::var_os("LANG").is_none() {
            cmd.env("LANG", "en_US.UTF-8");
        }
        if let Some(path_env) = merged_path.filter(|p| !p.trim().is_empty()) {
            cmd.env("PATH", path_env);
        }

        let app_output = app.clone();
        let app_exit = app.clone();

        self.spawn_command(
            cmd,
            shell_name,
            cwd_path.to_string_lossy().into_owned(),
            cols,
            rows,
            move |id, bytes| {
                let data_b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
                let _ = app_output.emit("terminal_output", TerminalOutputEvent { id, data_b64 });
            },
            move |id, code, signal| {
                let _ = app_exit.emit("terminal_exit", TerminalExitEvent { id, code, signal });
            },
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn spawn_command<FOut, FExit>(
        &self,
        cmd: CommandBuilder,
        shell_label: String,
        cwd_display: String,
        cols: Option<u16>,
        rows: Option<u16>,
        on_output: FOut,
        on_exit: FExit,
    ) -> AppResult<TerminalSpawnPayload>
    where
        FOut: Fn(String, &[u8]) + Send + 'static,
        FExit: Fn(String, Option<u32>, Option<String>) + Send + 'static,
    {
        let clamped_cols = cols.unwrap_or(DEFAULT_COLS).clamp(MIN_COLS, MAX_COLS);
        let clamped_rows = rows.unwrap_or(DEFAULT_ROWS).clamp(MIN_ROWS, MAX_ROWS);

        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: clamped_rows,
                cols: clamped_cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| AppError::Terminal(format!("Failed to open PTY: {e}")))?;

        let mut child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| AppError::Terminal(format!("Failed to spawn shell: {e}")))?;

        // Drop slave immediately in parent so master reader receives EOF when child exits.
        drop(pair.slave);

        let pid = child.process_id();
        let killer = child.clone_killer();

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| AppError::Terminal(format!("Failed to clone PTY reader: {e}")))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| AppError::Terminal(format!("Failed to acquire PTY writer: {e}")))?;

        let id = format!("term-{}", TERMINAL_SEQ.fetch_add(1, Ordering::Relaxed));
        let closing = Arc::new(AtomicBool::new(false));
        let session = Arc::new(TerminalSession {
            master: Arc::new(Mutex::new(Some(pair.master))),
            writer: Arc::new(Mutex::new(Some(writer))),
            killer: Mutex::new(killer),
            closing: Arc::clone(&closing),
        });

        {
            let mut guard = self
                .sessions
                .lock()
                .map_err(|_| AppError::Terminal("Terminal session map poisoned".to_string()))?;
            guard.insert(id.clone(), Arc::clone(&session));
        }

        let sessions_ref = Arc::clone(&self.sessions);
        let id_for_thread = id.clone();

        std::thread::Builder::new()
            .name(format!("luther-pty-{}", id))
            .spawn(move || {
                let mut buf = [0u8; 4096];
                loop {
                    match reader.read(&mut buf) {
                        Ok(0) => break,
                        Ok(n) => {
                            if closing.load(Ordering::Relaxed) {
                                break;
                            }
                            on_output(id_for_thread.clone(), &buf[..n]);
                        }
                        Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
                        Err(_) => break,
                    }
                }

                // Reap child to prevent zombies and capture exit status.
                let (code, signal) = match child.wait() {
                    Ok(status) => (
                        Some(status.exit_code()),
                        status.signal().map(str::to_string),
                    ),
                    Err(_) => (None, None),
                };

                if let Ok(mut guard) = sessions_ref.lock() {
                    guard.remove(&id_for_thread);
                }

                if !closing.load(Ordering::Relaxed) {
                    on_exit(id_for_thread, code, signal);
                }
            })
            .map_err(|e| {
                if let Ok(mut guard) = self.sessions.lock() {
                    guard.remove(&id);
                }
                session.terminate();
                AppError::Terminal(format!("Failed to start PTY reader thread: {e}"))
            })?;

        Ok(TerminalSpawnPayload {
            id,
            shell: shell_label,
            cwd: cwd_display,
            pid,
        })
    }

    pub fn write(&self, id: &str, data: &str) -> AppResult<()> {
        let writer_arc = {
            let guard = self
                .sessions
                .lock()
                .map_err(|_| AppError::Terminal("Terminal session map poisoned".to_string()))?;
            let Some(session) = guard.get(id) else {
                return Err(AppError::Terminal(format!("Terminal session not found: {id}")));
            };
            Arc::clone(&session.writer)
        };

        let mut writer_guard = writer_arc
            .lock()
            .map_err(|_| AppError::Terminal("Terminal writer lock poisoned".to_string()))?;
        let Some(writer) = writer_guard.as_mut() else {
            return Err(AppError::Terminal(format!("Terminal session closed: {id}")));
        };

        writer
            .write_all(data.as_bytes())
            .and_then(|_| writer.flush())
            .map_err(|e| AppError::Terminal(format!("Failed to write to PTY: {e}")))
    }

    pub fn resize(&self, id: &str, cols: u16, rows: u16) -> AppResult<()> {
        let master_arc = {
            let guard = self
                .sessions
                .lock()
                .map_err(|_| AppError::Terminal("Terminal session map poisoned".to_string()))?;
            let Some(session) = guard.get(id) else {
                return Err(AppError::Terminal(format!("Terminal session not found: {id}")));
            };
            Arc::clone(&session.master)
        };

        let master_guard = master_arc
            .lock()
            .map_err(|_| AppError::Terminal("Terminal master lock poisoned".to_string()))?;
        let Some(master) = master_guard.as_ref() else {
            return Err(AppError::Terminal(format!("Terminal session closed: {id}")));
        };

        master
            .resize(PtySize {
                rows: rows.clamp(MIN_ROWS, MAX_ROWS),
                cols: cols.clamp(MIN_COLS, MAX_COLS),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| AppError::Terminal(format!("Failed to resize PTY: {e}")))
    }

    pub fn kill(&self, id: &str) -> AppResult<()> {
        let removed = {
            let mut guard = self
                .sessions
                .lock()
                .map_err(|_| AppError::Terminal("Terminal session map poisoned".to_string()))?;
            guard.remove(id)
        };

        if let Some(session) = removed {
            session.terminate();
        }
        Ok(())
    }

    pub fn kill_all(&self) {
        let sessions: Vec<Arc<TerminalSession>> = {
            let Ok(mut guard) = self.sessions.lock() else {
                return;
            };
            guard.drain().map(|(_, s)| s).collect()
        };

        for session in sessions {
            session.terminate();
        }
    }

    #[cfg(test)]
    fn active_count(&self) -> usize {
        self.sessions.lock().map(|g| g.len()).unwrap_or(0)
    }
}

fn resolve_cwd(cwd: &str) -> AppResult<PathBuf> {
    let trimmed = cwd.trim();
    if !trimmed.is_empty() {
        let expanded = expand_tilde(trimmed);
        if expanded.is_dir() {
            return Ok(expanded);
        }
    }

    if let Ok(home) = std::env::var("HOME") {
        let home_path = PathBuf::from(&home);
        if home_path.is_dir() {
            return Ok(home_path);
        }
    }

    std::env::current_dir().map_err(|e| {
        AppError::InvalidPath(format!(
            "Working directory does not exist ({trimmed}) and fallback failed: {e}"
        ))
    })
}

fn resolve_user_shell() -> (String, String, bool) {
    let candidates: Vec<String> = [
        std::env::var("SHELL").ok(),
        Some("/bin/zsh".to_string()),
        Some("/bin/bash".to_string()),
        Some("/bin/sh".to_string()),
    ]
    .into_iter()
    .flatten()
    .filter(|s| !s.trim().is_empty())
    .collect();

    for candidate in candidates {
        let path = Path::new(&candidate);
        if is_executable_file(path) {
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("sh")
                .to_string();
            let supports_login = matches!(name.as_str(), "zsh" | "bash" | "fish" | "ksh");
            return (candidate, name, supports_login);
        }
    }

    ("/bin/sh".to_string(), "sh".to_string(), false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    #[test]
    fn spawns_reads_resizes_and_exits_cleanly() {
        let manager = TerminalManager::new();
        let (out_tx, out_rx) = mpsc::channel::<String>();
        let (exit_tx, exit_rx) = mpsc::channel::<Option<u32>>();

        let mut cmd = CommandBuilder::new("/bin/sh");
        cmd.args(["-c", "echo LUTHER_PTY_OK"]);

        let payload = manager
            .spawn_command(
                cmd,
                "sh".to_string(),
                "/tmp".to_string(),
                Some(80),
                Some(24),
                move |_id, bytes| {
                    let _ = out_tx.send(String::from_utf8_lossy(bytes).into_owned());
                },
                move |_id, code, _signal| {
                    let _ = exit_tx.send(code);
                },
            )
            .expect("spawn PTY");

        assert!(payload.id.starts_with("term-"));
        assert_eq!(payload.shell, "sh");

        let mut collected = String::new();
        while let Ok(chunk) = out_rx.recv_timeout(Duration::from_secs(3)) {
            collected.push_str(&chunk);
            if collected.contains("LUTHER_PTY_OK") {
                break;
            }
        }
        assert!(
            collected.contains("LUTHER_PTY_OK"),
            "Expected PTY output to contain LUTHER_PTY_OK, got: {collected:?}"
        );

        let exit_code = exit_rx
            .recv_timeout(Duration::from_secs(3))
            .expect("expected terminal exit event");
        assert_eq!(exit_code, Some(0));
        assert_eq!(manager.active_count(), 0);
    }

    #[test]
    fn writes_resizes_and_kills_all_active_sessions() {
        let manager = TerminalManager::new();
        let (out_tx, out_rx) = mpsc::channel::<String>();

        let cmd = CommandBuilder::new("/bin/sh");
        let payload = manager
            .spawn_command(
                cmd,
                "sh".to_string(),
                "/tmp".to_string(),
                Some(80),
                Some(24),
                move |_id, bytes| {
                    let _ = out_tx.send(String::from_utf8_lossy(bytes).into_owned());
                },
                move |_id, _code, _signal| {},
            )
            .expect("spawn interactive sh PTY");

        assert_eq!(manager.active_count(), 1);
        manager
            .resize(&payload.id, 100, 30)
            .expect("resize PTY should succeed");
        manager
            .write(&payload.id, "echo PING_PTY_42\n")
            .expect("write to PTY should succeed");

        let mut collected = String::new();
        while let Ok(chunk) = out_rx.recv_timeout(Duration::from_secs(3)) {
            collected.push_str(&chunk);
            if collected.contains("PING_PTY_42") {
                break;
            }
        }
        assert!(
            collected.contains("PING_PTY_42"),
            "Expected echoed output to contain PING_PTY_42, got: {collected:?}"
        );

        manager.kill_all();
        assert_eq!(manager.active_count(), 0);
    }
}

use crate::error::{AppError, AppResult};
use crate::pi::io::{spawn_stderr_reader, spawn_stdout_reader};
use crate::pi::path::{find_pi_binary, resolve_pi_state, CachedPathState, PiPathInfo};
use serde::Serialize;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;
use tokio::process::{ChildStdin, Command};
use tokio::sync::{oneshot, Mutex};
use tokio::task::JoinHandle;
use tokio::time::timeout;

#[cfg(unix)]
use std::os::unix::process::ExitStatusExt;

static GENERATION_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PiStatusPayload {
    pub status: String, // "running" | "stopped" | "not_found"
    pub pid: Option<u32>,
    pub cwd: Option<String>,
    pub pi_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PiExitPayload {
    pub code: Option<i32>,
    pub signal: Option<i32>,
    pub unexpected: bool,
}

pub struct PiProcess {
    pub generation: u64,
    pub pid: Option<u32>,
    pub cwd: String,
    pub stdin: Option<ChildStdin>,
    pub stdout_task: JoinHandle<()>,
    pub stderr_task: JoinHandle<()>,
    pub shutdown_tx: Option<oneshot::Sender<()>>,
    pub exit_done_rx: Option<oneshot::Receiver<()>>,
}

impl PiProcess {
    /// Gracefully stops this child process: sends abort, closes stdin (EOF),
    /// waits up to 2 seconds, then forces kill via supervisor task, and aborts reader tasks.
    pub async fn shutdown(mut self) {
        if let Some(mut stdin) = self.stdin.take() {
            let _ = stdin.write_all(b"{\"type\":\"abort\"}\n").await;
            let _ = stdin.flush().await;
            drop(stdin); // Closing stdin signals Pi RPC mode to begin orderly shutdown
        }

        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }

        if let Some(done_rx) = self.exit_done_rx.take() {
            let _ = timeout(Duration::from_millis(2600), done_rx).await;
        }

        self.stdout_task.abort();
        self.stderr_task.abort();
    }
}

pub type SharedPiProcess = Arc<Mutex<Option<PiProcess>>>;
pub type SharedPathCache = Arc<Mutex<Option<CachedPathState>>>;

pub struct PiRuntimeState {
    pub process: SharedPiProcess,
    pub path_cache: SharedPathCache,
}

impl PiRuntimeState {
    pub fn new() -> Self {
        Self {
            process: Arc::new(Mutex::new(None)),
            path_cache: Arc::new(Mutex::new(None)),
        }
    }

    pub async fn ensure_path_resolved(&self, custom_path: Option<String>) -> CachedPathState {
        let mut guard = self.path_cache.lock().await;
        if let Some(cached) = guard.as_ref() {
            if cached.custom_pi_path == custom_path {
                return cached.clone();
            }
            // Re-resolve using existing merged PATH without re-running login shell
            let resolved_pi = find_pi_binary(&cached.merged_path, custom_path.as_deref());
            let updated = CachedPathState {
                merged_path: cached.merged_path.clone(),
                resolved_pi,
                custom_pi_path: custom_path,
            };
            *guard = Some(updated.clone());
            return updated;
        }
        drop(guard);

        let state = resolve_pi_state(custom_path).await;
        let mut guard = self.path_cache.lock().await;
        *guard = Some(state.clone());
        state
    }

    pub async fn get_path_info(&self, custom_path: Option<String>) -> PiPathInfo {
        self.ensure_path_resolved(custom_path).await.to_info()
    }

    pub async fn stop_current(&self) {
        let existing = {
            let mut guard = self.process.lock().await;
            guard.take()
        };
        if let Some(proc) = existing {
            proc.shutdown().await;
        }
    }

    pub async fn start(
        &self,
        app: &AppHandle,
        cwd: String,
        custom_path: Option<String>,
        selected_skills: Option<Vec<String>>,
    ) -> AppResult<PiStatusPayload> {
        let cwd_path = crate::pi::path::expand_tilde(&cwd);
        if !cwd_path.is_dir() {
            return Err(AppError::InvalidPath(format!(
                "Working directory does not exist: {}",
                cwd_path.display()
            )));
        }
        let cwd = cwd_path.to_string_lossy().into_owned();

        let path_state = self.ensure_path_resolved(custom_path).await;
        let Some(pi_bin) = path_state.resolved_pi.clone() else {
            let _ = app.emit("pi_not_found", path_state.to_info());
            return Err(AppError::PiNotFound);
        };

        // Gracefully stop any existing Pi process first
        self.stop_current().await;

        let mut cmd = Command::new(&pi_bin);
        cmd.args(["--mode", "rpc"]);

        if let Some(skills) = selected_skills {
            cmd.arg("--no-skills");
            for skill_path in skills {
                let trimmed = skill_path.trim();
                if trimmed.is_empty() {
                    continue;
                }
                let expanded = crate::pi::path::expand_tilde(trimmed);
                if expanded.exists() {
                    cmd.arg("--skill").arg(expanded);
                }
            }
        }

        cmd.current_dir(&cwd_path)
            .env("PATH", &path_state.merged_path)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd
            .spawn()
            .map_err(|e| AppError::SpawnFailed(format!("{}: {e}", pi_bin.display())))?;

        let pid = child.id();
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| AppError::SpawnFailed("Failed to open child stdin".to_string()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| AppError::SpawnFailed("Failed to open child stdout".to_string()))?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| AppError::SpawnFailed("Failed to open child stderr".to_string()))?;

        let stdout_task = spawn_stdout_reader(stdout, app.clone());
        let stderr_task = spawn_stderr_reader(stderr, app.clone());

        let generation = GENERATION_COUNTER.fetch_add(1, Ordering::SeqCst);
        let (shutdown_tx, mut shutdown_rx) = oneshot::channel::<()>();
        let (exit_done_tx, exit_done_rx) = oneshot::channel::<()>();

        let process_slot = Arc::clone(&self.process);
        let app_for_wait = app.clone();

        tokio::spawn(async move {
            let (exit_status, unexpected) = tokio::select! {
                res = child.wait() => (res.ok(), true),
                _ = &mut shutdown_rx => {
                    let waited = timeout(Duration::from_secs(2), child.wait()).await;
                    match waited {
                        Ok(Ok(status)) => (Some(status), false),
                        _ => {
                            let _ = child.kill().await;
                            let status = child.wait().await.ok();
                            (status, false)
                        }
                    }
                }
            };

            let code = exit_status.and_then(|s| s.code());
            #[cfg(unix)]
            let signal = exit_status.and_then(|s| s.signal());
            #[cfg(not(unix))]
            let signal: Option<i32> = None;

            if unexpected {
                // Remove dead process from slot if it is still the active generation
                let mut guard = process_slot.lock().await;
                let dead = if guard.as_ref().is_some_and(|p| p.generation == generation) {
                    guard.take()
                } else {
                    None
                };
                drop(guard);
                if let Some(dead) = dead {
                    dead.stdout_task.abort();
                    dead.stderr_task.abort();
                }

                let _ = app_for_wait.emit(
                    "pi-exit",
                    PiExitPayload {
                        code,
                        signal,
                        unexpected: true,
                    },
                );
            }

            let _ = exit_done_tx.send(());
        });

        let pi_path_str = pi_bin.to_string_lossy().into_owned();
        let proc = PiProcess {
            generation,
            pid,
            cwd: cwd.clone(),
            stdin: Some(stdin),
            stdout_task,
            stderr_task,
            shutdown_tx: Some(shutdown_tx),
            exit_done_rx: Some(exit_done_rx),
        };

        {
            let mut guard = self.process.lock().await;
            *guard = Some(proc);
        }

        Ok(PiStatusPayload {
            status: "running".to_string(),
            pid,
            cwd: Some(cwd),
            pi_path: Some(pi_path_str),
        })
    }

    pub async fn send_command(&self, cmd_json: &str) -> AppResult<()> {
        // Validate strict JSON and compact to a single line (no unescaped embedded LF)
        let parsed: serde_json::Value =
            serde_json::from_str(cmd_json).map_err(|e| AppError::InvalidJson(e.to_string()))?;
        let mut serialized =
            serde_json::to_string(&parsed).map_err(|e| AppError::InvalidJson(e.to_string()))?;
        serialized.push('\n');

        let mut guard = self.process.lock().await;
        let proc = guard.as_mut().ok_or(AppError::ProcessNotRunning)?;
        let stdin = proc.stdin.as_mut().ok_or(AppError::ProcessNotRunning)?;

        stdin.write_all(serialized.as_bytes()).await?;
        stdin.flush().await?;
        Ok(())
    }

    pub async fn status(&self, custom_path: Option<String>) -> PiStatusPayload {
        let path_state = self.ensure_path_resolved(custom_path).await;
        let guard = self.process.lock().await;
        if let Some(proc) = guard.as_ref() {
            return PiStatusPayload {
                status: "running".to_string(),
                pid: proc.pid,
                cwd: Some(proc.cwd.clone()),
                pi_path: path_state
                    .resolved_pi
                    .map(|p| p.to_string_lossy().into_owned()),
            };
        }

        match path_state.resolved_pi {
            Some(pi_bin) => PiStatusPayload {
                status: "stopped".to_string(),
                pid: None,
                cwd: None,
                pi_path: Some(pi_bin.to_string_lossy().into_owned()),
            },
            None => PiStatusPayload {
                status: "not_found".to_string(),
                pid: None,
                cwd: None,
                pi_path: None,
            },
        }
    }
}

impl Default for PiRuntimeState {
    fn default() -> Self {
        Self::new()
    }
}

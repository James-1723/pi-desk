use crate::error::{AppError, AppResult};
use crate::pi::path::{expand_tilde, is_executable_file};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant, UNIX_EPOCH};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::Command;
use tokio::sync::{oneshot, Mutex};
use tokio::time::timeout;

pub const CUSTOM_CLAUDE_PATH_KEY: &str = "custom_claude_path";
const CLAUDE_TIMEOUT_SECS: u64 = 180;
const VERIFY_DEFAULT_TIMEOUT_SECS: u64 = 180;
const VERIFY_MIN_TIMEOUT_SECS: u64 = 5;
const VERIFY_MAX_TIMEOUT_SECS: u64 = 600;
const MAX_VERIFY_OUTPUT_BYTES: usize = 16 * 1024;
const MAX_DIFF_BYTES: usize = 48 * 1024;
const ALLOWED_READONLY_TOOLS: &str = "Read,Glob,Grep,LS";
const DEFAULT_LOCAL_REVIEWER_ENDPOINT: &str = "http://localhost:1234/v1/chat/completions";
const DEFAULT_LOCAL_REVIEWER_MODEL: &str = "google/gemma-4-12b-qat";
const DEFAULT_LOCAL_REVIEWER_TEMPERATURE: f64 = 0.3;
const LOCAL_REVIEW_TIMEOUT_SECS: u64 = 90;

const PLAN_JSON_SCHEMA: &str = r#"{
  "type": "object",
  "additionalProperties": false,
  "required": ["title", "goal", "steps"],
  "properties": {
    "title": { "type": "string", "minLength": 1 },
    "goal": { "type": "string", "minLength": 1 },
    "notes": { "type": "string" },
    "steps": {
      "type": "array",
      "minItems": 1,
      "maxItems": 12,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["id", "title", "description", "files", "acceptance"],
        "properties": {
          "id": { "type": "string", "minLength": 1 },
          "title": { "type": "string", "minLength": 1 },
          "description": { "type": "string", "minLength": 1 },
          "files": { "type": "array", "items": { "type": "string" } },
          "verify": { "type": "string" },
          "core": { "type": "boolean" },
          "acceptance": { "type": "array", "items": { "type": "string" } }
        }
      }
    }
  }
}"#;

const REVIEW_JSON_SCHEMA: &str = r#"{
  "type": "object",
  "additionalProperties": false,
  "required": ["verdict", "summary", "issues", "fixes"],
  "properties": {
    "verdict": { "type": "string", "enum": ["PASS", "FAIL"] },
    "summary": { "type": "string", "minLength": 1 },
    "issues": { "type": "array", "items": { "type": "string" } },
    "fixes": { "type": "array", "items": { "type": "string" } }
  }
}"#;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudePathInfo {
    pub path: Option<String>,
    pub custom_path: Option<String>,
    pub merged_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudePlanPayload {
    pub plan_json: Value,
    pub raw_output: String,
    pub session_id: Option<String>,
    pub cost_usd: Option<f64>,
    pub duration_ms: Option<u64>,
    pub model: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeReviewPayload {
    pub verdict: String,
    pub summary: String,
    pub issues: Vec<String>,
    pub fixes: Vec<String>,
    pub raw_output: String,
    pub reviewer: String,
    pub duration_ms: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeReviewRequest {
    pub cwd: String,
    pub plan_title: String,
    pub plan_goal: String,
    pub step_id: String,
    pub step_title: String,
    pub step_description: String,
    pub step_files: Vec<String>,
    pub step_acceptance: Vec<String>,
    pub execution_summary: String,
    pub diff_text: String,
    pub diff_stat: String,
    #[serde(default)]
    pub verify_command: Option<String>,
    #[serde(default)]
    pub verify_passed: Option<bool>,
    #[serde(default)]
    pub verify_output: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalReviewRequest {
    #[serde(default)]
    pub endpoint: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub temperature: Option<f64>,
    #[serde(flatten)]
    pub review: ClaudeReviewRequest,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowVerifyPayload {
    pub command: String,
    pub passed: bool,
    pub exit_code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub output: String,
    pub duration_ms: u64,
    pub timed_out: bool,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowPlanFileReadPayload {
    pub exists: bool,
    pub path: String,
    pub content: Option<String>,
    pub plan_json_exists: bool,
    pub plan_json_path: String,
    pub plan_json_content: Option<String>,
    pub plan_md_modified_ms: Option<u64>,
    pub plan_json_modified_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowPlanFileWritePayload {
    pub plan_md_path: String,
    pub plan_json_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowStepDiffPayload {
    pub is_git_repo: bool,
    pub status_summary: String,
    pub diff_stat: String,
    pub diff_text: String,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowAutoCommitPayload {
    pub committed: bool,
    pub commit_hash: Option<String>,
    pub message: String,
    pub files_changed: usize,
    pub skipped_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowReviewLogReadPayload {
    pub exists: bool,
    pub path: String,
    pub content: Option<String>,
}

struct ActiveRunSlot {
    run_id: u64,
    cancel_tx: oneshot::Sender<()>,
}

pub struct ClaudeRuntimeState {
    next_run_id: Arc<Mutex<u64>>,
    active_run: Arc<Mutex<Option<ActiveRunSlot>>>,
    active_verify: Arc<Mutex<Option<ActiveRunSlot>>>,
}

impl Default for ClaudeRuntimeState {
    fn default() -> Self {
        Self::new()
    }
}

impl ClaudeRuntimeState {
    pub fn new() -> Self {
        Self {
            next_run_id: Arc::new(Mutex::new(1)),
            active_run: Arc::new(Mutex::new(None)),
            active_verify: Arc::new(Mutex::new(None)),
        }
    }

    pub async fn cancel_active(&self) -> bool {
        let mut cancelled = false;
        {
            let mut guard = self.active_run.lock().await;
            if let Some(slot) = guard.take() {
                let _ = slot.cancel_tx.send(());
                cancelled = true;
            }
        }
        {
            let mut verify_guard = self.active_verify.lock().await;
            if let Some(slot) = verify_guard.take() {
                let _ = slot.cancel_tx.send(());
                cancelled = true;
            }
        }
        cancelled
    }

    pub async fn cancel_verify(&self) -> bool {
        let mut guard = self.active_verify.lock().await;
        if let Some(slot) = guard.take() {
            let _ = slot.cancel_tx.send(());
            return true;
        }
        false
    }

    async fn register_verify(&self) -> AppResult<(u64, oneshot::Receiver<()>)> {
        let mut guard = self.active_verify.lock().await;
        if guard.is_some() {
            return Err(AppError::Claude(
                "Another verification command is already running.".to_string(),
            ));
        }
        let mut id_guard = self.next_run_id.lock().await;
        let run_id = *id_guard;
        *id_guard += 1;
        drop(id_guard);

        let (tx, rx) = oneshot::channel();
        *guard = Some(ActiveRunSlot {
            run_id,
            cancel_tx: tx,
        });
        Ok((run_id, rx))
    }

    async fn clear_verify(&self, run_id: u64) {
        let mut guard = self.active_verify.lock().await;
        if guard.as_ref().is_some_and(|slot| slot.run_id == run_id) {
            *guard = None;
        }
    }

    pub async fn run_verify_command(
        &self,
        merged_path: &str,
        cwd: &str,
        command: &str,
        timeout_secs: Option<u64>,
    ) -> AppResult<WorkflowVerifyPayload> {
        let work_dir = validate_workspace_root(cwd)?;
        let trimmed_cmd = command.trim();
        if trimmed_cmd.is_empty() {
            return Err(AppError::Claude(
                "Verification command cannot be empty.".to_string(),
            ));
        }

        let effective_timeout = timeout_secs
            .unwrap_or(VERIFY_DEFAULT_TIMEOUT_SECS)
            .clamp(VERIFY_MIN_TIMEOUT_SECS, VERIFY_MAX_TIMEOUT_SECS);

        let (run_id, cancel_rx) = self.register_verify().await?;
        let result = self
            .run_verify_inner(merged_path, &work_dir, trimmed_cmd, effective_timeout, cancel_rx)
            .await;
        self.clear_verify(run_id).await;
        result
    }

    async fn run_verify_inner(
        &self,
        merged_path: &str,
        work_dir: &Path,
        command: &str,
        timeout_secs: u64,
        cancel_rx: oneshot::Receiver<()>,
    ) -> AppResult<WorkflowVerifyPayload> {
        let shell = if Path::new("/bin/zsh").is_file() {
            "/bin/zsh"
        } else {
            "/bin/sh"
        };

        let started = Instant::now();
        let mut cmd = Command::new(shell);
        cmd.current_dir(work_dir)
            .env("PATH", merged_path)
            .env("CI", "1")
            .args(["-c", command])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd.spawn().map_err(|e| {
            AppError::Claude(format!("Failed to spawn verification shell '{}': {}", shell, e))
        })?;

        let mut stdout = child
            .stdout
            .take()
            .ok_or_else(|| AppError::Claude("Verify stdout handle unavailable".to_string()))?;
        let mut stderr = child
            .stderr
            .take()
            .ok_or_else(|| AppError::Claude("Verify stderr handle unavailable".to_string()))?;

        let stdout_task = tokio::spawn(async move {
            let mut buf = Vec::new();
            let _ = stdout.read_to_end(&mut buf).await;
            buf
        });
        let stderr_task = tokio::spawn(async move {
            let mut buf = Vec::new();
            let _ = stderr.read_to_end(&mut buf).await;
            buf
        });

        let wait_result = tokio::select! {
            res = timeout(Duration::from_secs(timeout_secs), child.wait()) => {
                match res {
                    Ok(Ok(status)) => Ok((Some(status), false)),
                    Ok(Err(e)) => Err(AppError::Claude(format!("Verify command wait failed: {}", e))),
                    Err(_) => {
                        let _ = child.kill().await;
                        let _ = child.wait().await;
                        Ok((None, true))
                    }
                }
            }
            _ = cancel_rx => {
                let _ = child.kill().await;
                let _ = child.wait().await;
                Err(AppError::Claude("Verification command cancelled by user.".to_string()))
            }
        };

        let (status_opt, timed_out) = match wait_result {
            Ok(pair) => pair,
            Err(err) => {
                stdout_task.abort();
                stderr_task.abort();
                return Err(err);
            }
        };

        let stdout_bytes = timeout(Duration::from_secs(2), stdout_task)
            .await
            .ok()
            .and_then(Result::ok)
            .unwrap_or_default();
        let stderr_bytes = timeout(Duration::from_secs(2), stderr_task)
            .await
            .ok()
            .and_then(Result::ok)
            .unwrap_or_default();

        let duration_ms = started.elapsed().as_millis() as u64;
        let raw_stdout = String::from_utf8_lossy(&stdout_bytes).trim_end().to_string();
        let raw_stderr = String::from_utf8_lossy(&stderr_bytes).trim_end().to_string();

        let (stdout_clean, stdout_trunc) = truncate_verify_output(&raw_stdout, MAX_VERIFY_OUTPUT_BYTES);
        let (stderr_clean, stderr_trunc) = truncate_verify_output(&raw_stderr, MAX_VERIFY_OUTPUT_BYTES);

        let mut combined = String::new();
        if !stdout_clean.is_empty() {
            combined.push_str(&stdout_clean);
        }
        if !stderr_clean.is_empty() {
            if !combined.is_empty() {
                combined.push_str("\n--- stderr ---\n");
            }
            combined.push_str(&stderr_clean);
        }
        if timed_out {
            if !combined.is_empty() {
                combined.push('\n');
            }
            combined.push_str(&format!(
                "[Verification command timed out after {}s]",
                timeout_secs
            ));
        }

        let (output, combined_trunc) = truncate_verify_output(&combined, MAX_VERIFY_OUTPUT_BYTES);
        let exit_code = status_opt.and_then(|s| s.code());
        let passed = !timed_out && status_opt.is_some_and(|s| s.success());

        Ok(WorkflowVerifyPayload {
            command: command.to_string(),
            passed,
            exit_code,
            stdout: stdout_clean,
            stderr: stderr_clean,
            output,
            duration_ms,
            timed_out,
            truncated: stdout_trunc || stderr_trunc || combined_trunc,
        })
    }

    async fn register_run(&self) -> AppResult<(u64, oneshot::Receiver<()>)> {
        let mut guard = self.active_run.lock().await;
        if guard.is_some() {
            return Err(AppError::Claude(
                "Another Claude planning or review request is already running.".to_string(),
            ));
        }
        let mut id_guard = self.next_run_id.lock().await;
        let run_id = *id_guard;
        *id_guard += 1;
        drop(id_guard);

        let (tx, rx) = oneshot::channel();
        *guard = Some(ActiveRunSlot {
            run_id,
            cancel_tx: tx,
        });
        Ok((run_id, rx))
    }

    async fn clear_run(&self, run_id: u64) {
        let mut guard = self.active_run.lock().await;
        if guard.as_ref().is_some_and(|slot| slot.run_id == run_id) {
            *guard = None;
        }
    }

    pub async fn run_claude_json(
        &self,
        claude_bin: &Path,
        merged_path: &str,
        cwd: &str,
        prompt: &str,
        json_schema: &str,
    ) -> AppResult<String> {
        let work_dir = Path::new(cwd.trim());
        if !work_dir.is_dir() {
            return Err(AppError::InvalidPath(format!(
                "Workspace directory does not exist: {}",
                cwd
            )));
        }

        let (run_id, cancel_rx) = self.register_run().await?;

        let result = self
            .run_claude_inner(claude_bin, merged_path, work_dir, prompt, json_schema, cancel_rx)
            .await;

        self.clear_run(run_id).await;
        result
    }

    async fn run_claude_inner(
        &self,
        claude_bin: &Path,
        merged_path: &str,
        work_dir: &Path,
        prompt: &str,
        json_schema: &str,
        cancel_rx: oneshot::Receiver<()>,
    ) -> AppResult<String> {
        let effective_path = match claude_bin.parent().and_then(|p| p.to_str()) {
            Some(parent) if !parent.is_empty() && !merged_path.split(':').any(|d| d == parent) => {
                if merged_path.is_empty() {
                    parent.to_string()
                } else {
                    format!("{}:{}", parent, merged_path)
                }
            }
            _ => merged_path.to_string(),
        };

        let mut cmd = Command::new(claude_bin);
        cmd.current_dir(work_dir)
            .env("PATH", effective_path)
            .args([
                "-p",
                "--output-format",
                "json",
                "--json-schema",
                json_schema,
                "--allowedTools",
                ALLOWED_READONLY_TOOLS,
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd
            .spawn()
            .map_err(|e| AppError::Claude(format!("Failed to spawn claude CLI: {}", e)))?;

        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(prompt.as_bytes())
                .await
                .map_err(|e| AppError::Claude(format!("Failed to write prompt to claude stdin: {}", e)))?;
            let _ = stdin.shutdown().await;
        }

        let mut stdout = child
            .stdout
            .take()
            .ok_or_else(|| AppError::Claude("Claude stdout handle unavailable".to_string()))?;
        let mut stderr = child
            .stderr
            .take()
            .ok_or_else(|| AppError::Claude("Claude stderr handle unavailable".to_string()))?;

        let stdout_task = tokio::spawn(async move {
            let mut buf = Vec::new();
            let _ = stdout.read_to_end(&mut buf).await;
            buf
        });
        let stderr_task = tokio::spawn(async move {
            let mut buf = Vec::new();
            let _ = stderr.read_to_end(&mut buf).await;
            buf
        });

        let wait_outcome = tokio::select! {
            status_res = timeout(Duration::from_secs(CLAUDE_TIMEOUT_SECS), child.wait()) => {
                match status_res {
                    Ok(Ok(status)) => Ok(status),
                    Ok(Err(e)) => Err(AppError::Claude(format!("Claude process wait failed: {}", e))),
                    Err(_) => {
                        let _ = child.kill().await;
                        let _ = child.wait().await;
                        Err(AppError::Claude(format!(
                            "Claude CLI timed out after {} seconds.",
                            CLAUDE_TIMEOUT_SECS
                        )))
                    }
                }
            }
            _ = cancel_rx => {
                let _ = child.kill().await;
                let _ = child.wait().await;
                Err(AppError::Claude("Claude request cancelled by user.".to_string()))
            }
        };

        let status = match wait_outcome {
            Ok(s) => s,
            Err(err) => {
                stdout_task.abort();
                stderr_task.abort();
                return Err(err);
            }
        };

        let stdout_bytes = stdout_task.await.unwrap_or_default();
        let stderr_bytes = stderr_task.await.unwrap_or_default();
        let stdout_text = String::from_utf8_lossy(&stdout_bytes).trim().to_string();
        let stderr_text = String::from_utf8_lossy(&stderr_bytes).trim().to_string();

        if !status.success() {
            let detail = if !stderr_text.is_empty() {
                stderr_text
            } else if !stdout_text.is_empty() {
                stdout_text
            } else {
                format!("Exit code {:?}", status.code())
            };
            return Err(AppError::Claude(format!("claude CLI failed: {}", detail)));
        }

        if stdout_text.is_empty() {
            return Err(AppError::Claude(
                "claude CLI exited successfully but returned empty stdout.".to_string(),
            ));
        }

        Ok(stdout_text)
    }

    pub async fn run_local_review(
        &self,
        req: &LocalReviewRequest,
    ) -> AppResult<ClaudeReviewPayload> {
        let endpoint = req
            .endpoint
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(DEFAULT_LOCAL_REVIEWER_ENDPOINT);

        if !(endpoint.starts_with("http://") || endpoint.starts_with("https://")) {
            return Err(AppError::Claude(format!(
                "Local reviewer endpoint must start with http:// or https://: {}",
                endpoint
            )));
        }

        let model = req
            .model
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(DEFAULT_LOCAL_REVIEWER_MODEL);

        let temperature = req
            .temperature
            .filter(|v| v.is_finite())
            .map(|v| v.clamp(0.0, 1.0))
            .unwrap_or(DEFAULT_LOCAL_REVIEWER_TEMPERATURE);

        let (run_id, cancel_rx) = self.register_run().await?;
        let started = Instant::now();

        let result = self
            .run_local_review_inner(endpoint, model, temperature, &req.review, cancel_rx, started)
            .await;

        self.clear_run(run_id).await;
        result
    }

    async fn run_local_review_inner(
        &self,
        endpoint: &str,
        model: &str,
        temperature: f64,
        review_req: &ClaudeReviewRequest,
        cancel_rx: oneshot::Receiver<()>,
        started: Instant,
    ) -> AppResult<ClaudeReviewPayload> {
        let (system_prompt, user_prompt) = build_local_code_prompt(review_req);
        let body = serde_json::json!({
            "model": model,
            "temperature": temperature,
            "messages": [
                { "role": "system", "content": system_prompt },
                { "role": "user", "content": user_prompt }
            ]
        });
        let body_bytes = serde_json::to_vec(&body)
            .map_err(|e| AppError::Claude(format!("Failed to serialize local review request: {}", e)))?;

        let curl_bin = if is_executable_file(Path::new("/usr/bin/curl")) {
            "/usr/bin/curl"
        } else {
            "curl"
        };

        let mut cmd = Command::new(curl_bin);
        cmd.args([
            "--silent",
            "--show-error",
            "--connect-timeout",
            "10",
            "--max-time",
            &LOCAL_REVIEW_TIMEOUT_SECS.to_string(),
            "-X",
            "POST",
            "-H",
            "Content-Type: application/json",
            "--data-binary",
            "@-",
            "-w",
            "\n%{http_code}",
            endpoint,
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

        let mut child = cmd.spawn().map_err(|e| {
            AppError::Claude(format!("Failed to invoke curl for local reviewer: {}", e))
        })?;

        if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(&body_bytes).await.map_err(|e| {
                AppError::Claude(format!("Failed to write local review JSON body: {}", e))
            })?;
            let _ = stdin.shutdown().await;
        }

        let mut stdout = child
            .stdout
            .take()
            .ok_or_else(|| AppError::Claude("Local reviewer stdout handle unavailable".to_string()))?;
        let mut stderr = child
            .stderr
            .take()
            .ok_or_else(|| AppError::Claude("Local reviewer stderr handle unavailable".to_string()))?;

        let stdout_task = tokio::spawn(async move {
            let mut buf = Vec::new();
            let _ = stdout.read_to_end(&mut buf).await;
            buf
        });
        let stderr_task = tokio::spawn(async move {
            let mut buf = Vec::new();
            let _ = stderr.read_to_end(&mut buf).await;
            buf
        });

        let wait_outcome = tokio::select! {
            status_res = timeout(Duration::from_secs(LOCAL_REVIEW_TIMEOUT_SECS + 5), child.wait()) => {
                match status_res {
                    Ok(Ok(status)) => Ok(status),
                    Ok(Err(e)) => Err(AppError::Claude(format!("Local reviewer process wait failed: {}", e))),
                    Err(_) => {
                        let _ = child.kill().await;
                        let _ = child.wait().await;
                        Err(AppError::Claude(format!(
                            "Local reviewer timed out after {} seconds.",
                            LOCAL_REVIEW_TIMEOUT_SECS
                        )))
                    }
                }
            }
            _ = cancel_rx => {
                let _ = child.kill().await;
                let _ = child.wait().await;
                Err(AppError::Claude("Claude request cancelled by user.".to_string()))
            }
        };

        let status = match wait_outcome {
            Ok(s) => s,
            Err(err) => {
                stdout_task.abort();
                stderr_task.abort();
                return Err(err);
            }
        };

        let stdout_bytes = stdout_task.await.unwrap_or_default();
        let stderr_bytes = stderr_task.await.unwrap_or_default();
        let stdout_text = String::from_utf8_lossy(&stdout_bytes).to_string();
        let stderr_text = String::from_utf8_lossy(&stderr_bytes).trim().to_string();
        let duration_ms = Some(started.elapsed().as_millis() as u64);

        if !status.success() {
            let detail = if !stderr_text.is_empty() {
                stderr_text
            } else {
                format!("curl exit code {:?}", status.code())
            };
            return Err(AppError::Claude(format!(
                "Local reviewer unreachable at {}: {}",
                endpoint, detail
            )));
        }

        let (response_body, http_code_str) = match stdout_text.rsplit_once('\n') {
            Some((body_part, code_part)) => (body_part.trim(), code_part.trim()),
            None => (stdout_text.trim(), ""),
        };
        let http_code = http_code_str.parse::<u16>().unwrap_or(0);
        if !(200..300).contains(&http_code) {
            let snippet: String = response_body.chars().take(320).collect();
            return Err(AppError::Claude(format!(
                "Local reviewer HTTP {} from {}: {}",
                http_code,
                endpoint,
                if snippet.is_empty() { "(empty response)" } else { &snippet }
            )));
        }

        parse_openai_chat_completion_review(response_body, model, duration_ms)
    }
}

fn parse_semver_tuple(name: &str) -> (u64, u64, u64) {
    let trimmed = name.trim().strip_prefix('v').unwrap_or(name.trim());
    let mut parts = trimmed.split('.');
    let major = parts.next().and_then(|p| p.parse::<u64>().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|p| p.parse::<u64>().ok()).unwrap_or(0);
    let patch = parts
        .next()
        .and_then(|p| p.split('-').next())
        .and_then(|p| p.parse::<u64>().ok())
        .unwrap_or(0);
    (major, minor, patch)
}

fn discover_versioned_claude_bins(base_dir: &Path, sub_rel: &[&str]) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(base_dir) else {
        return Vec::new();
    };
    let mut versioned: Vec<((u64, u64, u64), PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        let mut candidate = entry.path();
        if !candidate.is_dir() {
            continue;
        }
        for seg in sub_rel {
            candidate = candidate.join(seg);
        }
        if is_executable_file(&candidate) {
            let name = entry.file_name().to_string_lossy().into_owned();
            versioned.push((parse_semver_tuple(&name), candidate));
        }
    }
    versioned.sort_by(|a, b| b.0.cmp(&a.0));
    versioned.into_iter().map(|(_, p)| p).collect()
}

fn well_known_claude_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();

    if let Ok(home_str) = std::env::var("HOME") {
        let home = PathBuf::from(&home_str);
        // Official Claude Code local/native installer & common user bin locations
        candidates.push(home.join(".claude").join("local").join("claude"));
        candidates.push(
            home.join(".claude")
                .join("local")
                .join("node_modules")
                .join(".bin")
                .join("claude"),
        );
        candidates.push(home.join(".claude").join("bin").join("claude"));
        candidates.push(home.join(".local").join("bin").join("claude"));
        candidates.push(home.join(".npm-global").join("bin").join("claude"));
        candidates.push(home.join(".npm").join("bin").join("claude"));
        candidates.push(home.join("Library").join("pnpm").join("claude"));
        candidates.push(home.join(".local").join("share").join("pnpm").join("claude"));
        candidates.push(home.join(".bun").join("bin").join("claude"));
        candidates.push(home.join(".volta").join("bin").join("claude"));
        candidates.push(home.join(".asdf").join("shims").join("claude"));
        candidates.push(home.join(".local").join("share").join("mise").join("shims").join("claude"));
        candidates.push(home.join(".mise").join("shims").join("claude"));
        candidates.push(home.join(".fnm").join("current").join("bin").join("claude"));
        candidates.push(
            home.join("Library")
                .join("Application Support")
                .join("fnm")
                .join("aliases")
                .join("default")
                .join("bin")
                .join("claude"),
        );

        // Versioned fnm installations (macOS & XDG)
        candidates.extend(discover_versioned_claude_bins(
            &home
                .join("Library")
                .join("Application Support")
                .join("fnm")
                .join("node-versions"),
            &["installation", "bin", "claude"],
        ));
        candidates.extend(discover_versioned_claude_bins(
            &home
                .join(".local")
                .join("share")
                .join("fnm")
                .join("node-versions"),
            &["installation", "bin", "claude"],
        ));

        // Claude Desktop bundled claude-code CLI on macOS (newest version first)
        candidates.extend(discover_versioned_claude_bins(
            &home
                .join("Library")
                .join("Application Support")
                .join("Claude")
                .join("claude-code"),
            &["claude"],
        ));
    }

    candidates.push(PathBuf::from("/opt/homebrew/bin/claude"));
    candidates.push(PathBuf::from("/usr/local/bin/claude"));
    candidates.push(PathBuf::from("/usr/bin/claude"));

    candidates
}

fn strip_quotes(raw: &str) -> &str {
    let s = raw.trim();
    if s.len() >= 2
        && ((s.starts_with('\'') && s.ends_with('\'')) || (s.starts_with('"') && s.ends_with('"')))
    {
        &s[1..s.len() - 1]
    } else {
        s
    }
}

/// Extracts candidate executable paths from login-shell `whence`/`type`/`command -v`/`alias` output.
pub fn extract_claude_candidates_from_shell_output(raw: &str) -> Vec<PathBuf> {
    let mut out = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        // Case 1: direct absolute or ~ path line
        if trimmed.starts_with('/') || trimmed.starts_with("~/") {
            let token = trimmed.split_whitespace().next().unwrap_or(trimmed);
            out.push(expand_tilde(strip_quotes(token)));
            continue;
        }

        // Case 2: alias definition: `alias claude='/path/to/claude'` or `claude='/path/to/claude'`
        if let Some(after_eq) = trimmed.split_once('=').map(|(_, rhs)| rhs) {
            let unquoted = strip_quotes(after_eq);
            if let Some(first_tok) = unquoted.split_whitespace().next() {
                let cleaned = strip_quotes(first_tok);
                if cleaned.starts_with('/') || cleaned.starts_with("~/") {
                    out.push(expand_tilde(cleaned));
                    continue;
                }
            }
        }

        // Case 3: `claude is aliased to '/path/to/claude'` or `claude is /path/to/claude`
        for marker in ["aliased to ", " is "] {
            if let Some((_, rhs)) = trimmed.split_once(marker) {
                let unquoted = strip_quotes(rhs);
                if let Some(first_tok) = unquoted.split_whitespace().next() {
                    let cleaned = strip_quotes(first_tok);
                    if cleaned.starts_with('/') || cleaned.starts_with("~/") {
                        out.push(expand_tilde(cleaned));
                        break;
                    }
                }
            }
        }
    }
    out
}

async fn probe_claude_from_login_shell() -> Option<PathBuf> {
    let shell = std::env::var("SHELL")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "/bin/zsh".to_string());

    let probe_cmd = "whence -p claude 2>/dev/null || type -P claude 2>/dev/null || command -v claude 2>/dev/null; alias claude 2>/dev/null || true";
    let fut = Command::new(&shell)
        .args(["-ilc", probe_cmd])
        .kill_on_drop(true)
        .output();

    if let Ok(Ok(output)) = timeout(Duration::from_secs(4), fut).await {
        let stdout = String::from_utf8_lossy(&output.stdout);
        for candidate in extract_claude_candidates_from_shell_output(&stdout) {
            if is_executable_file(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

/// Finds `claude` binary checking optional custom override first, then `merged_path`,
/// then well-known Claude Code / Node / package-manager install locations.
pub fn find_claude_binary(merged_path: &str, custom_path: Option<&str>) -> Option<PathBuf> {
    if let Some(custom) = custom_path.map(str::trim).filter(|s| !s.is_empty()) {
        let expanded = expand_tilde(custom);
        if is_executable_file(&expanded) {
            return Some(expanded);
        }
    }

    for dir in merged_path.split(':') {
        if dir.is_empty() {
            continue;
        }
        let candidate = Path::new(dir).join("claude");
        if is_executable_file(&candidate) {
            return Some(candidate);
        }
    }

    for candidate in well_known_claude_candidates() {
        if is_executable_file(&candidate) {
            return Some(candidate);
        }
    }

    None
}

/// Async resolver that falls back to probing the user's interactive login shell
/// (including zsh/bash aliases created by `claude migrate-installer`) if static paths miss.
pub async fn resolve_claude_binary_async(
    merged_path: &str,
    custom_path: Option<&str>,
) -> Option<PathBuf> {
    if let Some(found) = find_claude_binary(merged_path, custom_path) {
        return Some(found);
    }
    probe_claude_from_login_shell().await
}

pub async fn resolve_claude_path_info_async(
    merged_path: String,
    custom_path: Option<String>,
) -> ClaudePathInfo {
    let resolved = resolve_claude_binary_async(&merged_path, custom_path.as_deref()).await;
    ClaudePathInfo {
        path: resolved.map(|p| p.to_string_lossy().into_owned()),
        custom_path,
        merged_path,
    }
}

pub fn build_planning_prompt(goal: &str, existing_plan_md: Option<&str>) -> String {
    let mut prompt = String::new();
    prompt.push_str(
        "You are a senior software architect creating an actionable, minimal-risk implementation plan for Pi Coding Agent.\n",
    );
    prompt.push_str(
        "Inspect the workspace read-only if helpful, then produce a crisp, ordered plan in JSON matching the required schema.\n",
    );
    prompt.push_str("Guidelines:\n");
    prompt.push_str("- Break the goal into 2 to 7 small, independently verifiable steps (IDs: S1, S2, ...).\n");
    prompt.push_str("- Each step must list exact target file paths, clear implementation instructions, a short verify command if applicable, and concrete acceptance criteria.\n");
    prompt.push_str("- Optionally set \"core\": true on core runtime/state/backend/high-risk steps and \"core\": false on lightweight docs/formatting steps.\n");
    prompt.push_str("- Keep code identifiers and file paths in English; you may match the user's language for titles/descriptions.\n\n");
    prompt.push_str("## User Goal\n");
    prompt.push_str(goal.trim());
    prompt.push('\n');

    if let Some(existing) = existing_plan_md.map(str::trim).filter(|s| !s.is_empty()) {
        prompt.push_str("\n## Existing PLAN.md Context (revise or replace cleanly)\n");
        prompt.push_str(existing);
        prompt.push('\n');
    }

    prompt
}

pub fn build_review_prompt(req: &ClaudeReviewRequest) -> String {
    let mut prompt = String::new();
    prompt.push_str(
        "You are a strict senior code reviewer verifying a single implemented step from PLAN.md.\n",
    );
    prompt.push_str(
        "Review ONLY whether this step satisfies its description and acceptance criteria cleanly, safely, and without regressions.\n",
    );
    prompt.push_str(
        "Formatting rules (aligned with CODE_PROMPT):\n\
         - Return verdict as PASS or FAIL.\n\
         - Write summary, issues, and fixes in Traditional Chinese (繁體中文), while keeping code identifiers, file paths, and code snippets in English.\n\
         - If PASS, keep issues and fixes empty arrays.\n\
         - If FAIL, list concrete issues and actionable fixes.\n\n",
    );

    prompt.push_str(&format!("## Plan: {}\n", req.plan_title));
    prompt.push_str(&format!("Overall Goal: {}\n\n", req.plan_goal));
    prompt.push_str(&format!("## Step {}: {}\n", req.step_id, req.step_title));
    prompt.push_str(&format!("Description:\n{}\n\n", req.step_description));

    if !req.step_files.is_empty() {
        prompt.push_str("Target Files:\n");
        for f in &req.step_files {
            prompt.push_str(&format!("- {}\n", f));
        }
        prompt.push('\n');
    }

    if !req.step_acceptance.is_empty() {
        prompt.push_str("Acceptance Criteria:\n");
        for a in &req.step_acceptance {
            prompt.push_str(&format!("- {}\n", a));
        }
        prompt.push('\n');
    }

    if !req.execution_summary.trim().is_empty() {
        prompt.push_str("## Pi Execution Summary\n");
        prompt.push_str(req.execution_summary.trim());
        prompt.push_str("\n\n");
    }

    if let Some(verify_cmd) = req
        .verify_command
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let status_label = match req.verify_passed {
            Some(true) => "PASSED",
            Some(false) => "FAILED",
            None => "UNKNOWN",
        };
        prompt.push_str(&format!(
            "## Verification Command Result ({})\nCommand: `{}`\n",
            status_label, verify_cmd
        ));
        if let Some(verify_out) = req
            .verify_output
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            prompt.push_str("```\n");
            prompt.push_str(verify_out);
            prompt.push_str("\n```\n\n");
        } else {
            prompt.push('\n');
        }
    }

    if !req.diff_stat.trim().is_empty() {
        prompt.push_str("## Workspace Diff Stat\n");
        prompt.push_str(req.diff_stat.trim());
        prompt.push_str("\n\n");
    }

    prompt.push_str("## Workspace Git Diff\n");
    if req.diff_text.trim().is_empty() {
        prompt.push_str("(No git diff captured; inspect the target files read-only if needed.)\n");
    } else {
        prompt.push_str(req.diff_text.trim());
        prompt.push('\n');
    }

    prompt
}

/// Builds the local LM Studio `CODE_PROMPT` pair aligned with `verify_action.py`:
/// Line 1 strictly `VERDICT: PASS` or `VERDICT: FAIL`, Traditional Chinese issues & fixes,
/// English code identifiers/paths/snippets.
pub fn build_local_code_prompt(req: &ClaudeReviewRequest) -> (String, String) {
    let system_prompt = "\
You are a strict local code reviewer following the CODE_PROMPT protocol.
Output rules (MUST FOLLOW EXACTLY):
1. Line 1 MUST be strictly `VERDICT: PASS` or `VERDICT: FAIL`.
2. Immediately after Line 1, write a concise 1–2 sentence summary in Traditional Chinese (繁體中文).
3. If `VERDICT: FAIL`, include sections headed `問題：` and `修正方案：` with `- ` bullet items written in Traditional Chinese (繁體中文).
4. Keep all code identifiers, file paths, CLI commands, and code snippets in English.
5. Focus strictly on correctness, safety, edge cases, and whether the step satisfies its acceptance criteria without regressions."
        .to_string();

    let mut user = String::new();
    user.push_str(&format!("## Plan: {}\n", req.plan_title));
    user.push_str(&format!("Goal: {}\n\n", req.plan_goal));
    user.push_str(&format!("## Step {}: {}\n", req.step_id, req.step_title));
    user.push_str(&format!("Description:\n{}\n\n", req.step_description));

    if !req.step_files.is_empty() {
        user.push_str("Target Files:\n");
        for f in &req.step_files {
            user.push_str(&format!("- {}\n", f));
        }
        user.push('\n');
    }

    if !req.step_acceptance.is_empty() {
        user.push_str("Acceptance Criteria:\n");
        for a in &req.step_acceptance {
            user.push_str(&format!("- {}\n", a));
        }
        user.push('\n');
    }

    if !req.execution_summary.trim().is_empty() {
        user.push_str("## Execution Summary\n");
        user.push_str(req.execution_summary.trim());
        user.push_str("\n\n");
    }

    if let Some(verify_cmd) = req
        .verify_command
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let status_label = match req.verify_passed {
            Some(true) => "PASSED",
            Some(false) => "FAILED",
            None => "UNKNOWN",
        };
        user.push_str(&format!(
            "## Verification Result ({})\nCommand: `{}`\n",
            status_label, verify_cmd
        ));
        if let Some(verify_out) = req
            .verify_output
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            user.push_str("```\n");
            user.push_str(verify_out);
            user.push_str("\n```\n\n");
        } else {
            user.push('\n');
        }
    }

    if !req.diff_stat.trim().is_empty() {
        user.push_str("## Diff Stat\n");
        user.push_str(req.diff_stat.trim());
        user.push_str("\n\n");
    }

    user.push_str("## Git Diff\n");
    if req.diff_text.trim().is_empty() {
        user.push_str("(No git diff captured.)\n");
    } else {
        user.push_str(req.diff_text.trim());
        user.push('\n');
    }

    (system_prompt, user)
}

fn strip_reasoning_tags(text: &str) -> String {
    let mut current = text.trim().to_string();
    for (open_tag, close_tag) in [("<think>", "</think>"), ("<thought>", "</thought>")] {
        loop {
            let lower = current.to_ascii_lowercase();
            let Some(start) = lower.find(open_tag) else {
                break;
            };
            if let Some(end_rel) = lower[start + open_tag.len()..].find(close_tag) {
                let end = start + open_tag.len() + end_rel + close_tag.len();
                current = format!("{}{}", &current[..start], &current[end..]);
                current = current.trim().to_string();
            } else {
                break;
            }
        }
    }
    current
}

/// Parses an OpenAI-compatible Chat Completions response from LM Studio into a ClaudeReviewPayload.
pub fn parse_openai_chat_completion_review(
    response_body: &str,
    model: &str,
    duration_ms: Option<u64>,
) -> AppResult<ClaudeReviewPayload> {
    let parsed: Value = serde_json::from_str(response_body).map_err(|e| {
        AppError::Claude(format!(
            "Failed to parse local reviewer JSON response: {}",
            e
        ))
    })?;

    if let Some(err_msg) = parsed
        .get("error")
        .and_then(|e| e.get("message").and_then(Value::as_str).or_else(|| e.as_str()))
    {
        return Err(AppError::Claude(format!(
            "Local reviewer error: {}",
            err_msg
        )));
    }

    let content_val = parsed
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first())
        .and_then(|c| c.get("message"))
        .and_then(|m| m.get("content"))
        .ok_or_else(|| {
            AppError::Claude("Local reviewer response missing choices[0].message.content.".to_string())
        })?;

    let raw_content = if let Some(s) = content_val.as_str() {
        s.to_string()
    } else if let Some(parts) = content_val.as_array() {
        parts
            .iter()
            .filter_map(|p| p.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n")
    } else {
        String::new()
    };

    let cleaned = strip_reasoning_tags(&raw_content);
    if cleaned.trim().is_empty() {
        return Err(AppError::Claude(
            "Local reviewer returned empty message content.".to_string(),
        ));
    }

    let mut payload = parse_plain_verdict_text(&cleaned, duration_ms);
    let actual_model = parsed
        .get("model")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(model);
    payload.reviewer = format!("lmstudio:{}", actual_model);
    Ok(payload)
}

fn parse_envelope(stdout: &str) -> AppResult<Value> {
    if let Ok(val) = serde_json::from_str::<Value>(stdout) {
        return Ok(val);
    }
    // Fallback: locate the last valid JSON line in stdout
    for line in stdout.lines().rev() {
        let trimmed = line.trim();
        if trimmed.starts_with('{') && trimmed.ends_with('}') {
            if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                return Ok(val);
            }
        }
    }
    Err(AppError::Claude(
        "Unable to parse JSON envelope from claude CLI output.".to_string(),
    ))
}

fn extract_json_from_text(text: &str) -> Option<Value> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
        if val.is_object() {
            return Some(val);
        }
    }

    // Strip markdown ```json ... ``` fences if present
    if let Some(start) = trimmed.find("```") {
        let after_ticks = &trimmed[start + 3..];
        let body_start = after_ticks.find('\n').map(|idx| idx + 1).unwrap_or(0);
        let body = &after_ticks[body_start..];
        if let Some(end) = body.find("```") {
            let candidate = body[..end].trim();
            if let Ok(val) = serde_json::from_str::<Value>(candidate) {
                if val.is_object() {
                    return Some(val);
                }
            }
        }
    }

    // Slice outermost { ... }
    if let (Some(open), Some(close)) = (trimmed.find('{'), trimmed.rfind('}')) {
        if close > open {
            if let Ok(val) = serde_json::from_str::<Value>(&trimmed[open..=close]) {
                if val.is_object() {
                    return Some(val);
                }
            }
        }
    }

    None
}

/// Parses Claude CLI JSON envelope for planning: prefers `structured_output`, falls back to `result`.
pub fn parse_claude_plan_envelope(stdout: &str) -> AppResult<ClaudePlanPayload> {
    let envelope = parse_envelope(stdout)?;

    if envelope
        .get("is_error")
        .and_then(Value::as_bool)
        .unwrap_or(false)
    {
        let err_msg = envelope
            .get("result")
            .and_then(Value::as_str)
            .or_else(|| envelope.get("error").and_then(Value::as_str))
            .unwrap_or("Claude returned is_error=true");
        return Err(AppError::Claude(err_msg.to_string()));
    }

    let plan_json = envelope
        .get("structured_output")
        .filter(|v| v.is_object())
        .cloned()
        .or_else(|| {
            envelope.get("result").and_then(|res| {
                if res.is_object() {
                    Some(res.clone())
                } else {
                    res.as_str().and_then(extract_json_from_text)
                }
            })
        })
        .or_else(|| {
            if envelope.get("steps").is_some() {
                Some(envelope.clone())
            } else {
                None
            }
        })
        .ok_or_else(|| {
            AppError::Claude(
                "Claude response contained neither `structured_output` nor parseable plan JSON in `result`."
                    .to_string(),
            )
        })?;

    Ok(ClaudePlanPayload {
        plan_json,
        raw_output: stdout.to_string(),
        session_id: envelope
            .get("session_id")
            .and_then(Value::as_str)
            .map(str::to_string),
        cost_usd: envelope.get("total_cost_usd").and_then(Value::as_f64),
        duration_ms: envelope.get("duration_ms").and_then(Value::as_u64),
        model: envelope
            .get("model")
            .and_then(Value::as_str)
            .map(str::to_string),
    })
}

fn value_to_string_list(val: Option<&Value>) -> Vec<String> {
    val.and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

fn parse_plain_verdict_text(raw: &str, duration_ms: Option<u64>) -> ClaudeReviewPayload {
    let trimmed = raw.trim();
    let mut lines = trimmed.lines();
    let first = lines.find(|l| !l.trim().is_empty()).unwrap_or("");
    let verdict = if first.to_ascii_uppercase().contains("VERDICT: PASS")
        || first.to_ascii_uppercase().trim() == "PASS"
    {
        "PASS"
    } else {
        "FAIL"
    };

    let mut summary_lines = Vec::new();
    let mut issues = Vec::new();
    let mut fixes = Vec::new();
    let mut mode = "summary";

    for line in lines {
        let t = line.trim();
        if t.starts_with("問題") || t.to_ascii_lowercase().starts_with("issues") {
            mode = "issues";
            continue;
        }
        if t.starts_with("修正方案")
            || t.starts_with("建議修正")
            || t.to_ascii_lowercase().starts_with("fixes")
        {
            mode = "fixes";
            continue;
        }
        if let Some(item) = t
            .strip_prefix("- ")
            .or_else(|| t.strip_prefix("* "))
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            match mode {
                "issues" => issues.push(item.to_string()),
                "fixes" => fixes.push(item.to_string()),
                _ => summary_lines.push(item.to_string()),
            }
        } else if mode == "summary" && !t.is_empty() {
            summary_lines.push(t.to_string());
        }
    }

    let summary = if summary_lines.is_empty() {
        if verdict == "PASS" {
            "審查通過，符合此步驟的驗收條件。".to_string()
        } else {
            "審查發現問題，請依修正方案調整後重新驗證。".to_string()
        }
    } else {
        summary_lines.join(" ")
    };

    ClaudeReviewPayload {
        verdict: verdict.to_string(),
        summary,
        issues,
        fixes,
        raw_output: trimmed.to_string(),
        reviewer: "claude".to_string(),
        duration_ms,
    }
}

/// Parses Claude CLI JSON envelope for review: prefers `structured_output`, falls back to `result` JSON or `VERDICT:` text.
pub fn parse_claude_review_envelope(stdout: &str) -> AppResult<ClaudeReviewPayload> {
    let envelope = parse_envelope(stdout)?;

    if envelope
        .get("is_error")
        .and_then(Value::as_bool)
        .unwrap_or(false)
    {
        let err_msg = envelope
            .get("result")
            .and_then(Value::as_str)
            .or_else(|| envelope.get("error").and_then(Value::as_str))
            .unwrap_or("Claude review returned is_error=true");
        return Err(AppError::Claude(err_msg.to_string()));
    }

    let duration_ms = envelope.get("duration_ms").and_then(Value::as_u64);

    let structured = envelope
        .get("structured_output")
        .filter(|v| v.is_object())
        .cloned()
        .or_else(|| {
            envelope.get("result").and_then(|res| {
                if res.is_object() {
                    Some(res.clone())
                } else {
                    res.as_str().and_then(extract_json_from_text)
                }
            })
        });

    if let Some(obj) = structured {
        let verdict_raw = obj
            .get("verdict")
            .and_then(Value::as_str)
            .unwrap_or("FAIL")
            .trim()
            .to_ascii_uppercase();
        let verdict = if verdict_raw == "PASS" { "PASS" } else { "FAIL" }.to_string();
        let summary = obj
            .get("summary")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(if verdict == "PASS" {
                "審查通過。"
            } else {
                "審查未通過，請檢視下方問題。"
            })
            .to_string();
        let issues = value_to_string_list(obj.get("issues"));
        let fixes = value_to_string_list(obj.get("fixes"));

        let mut canonical_raw = format!("VERDICT: {}\n\n{}", verdict, summary);
        if !issues.is_empty() {
            canonical_raw.push_str("\n\n問題：\n");
            for issue in &issues {
                canonical_raw.push_str(&format!("- {}\n", issue));
            }
        }
        if !fixes.is_empty() {
            canonical_raw.push_str("\n\n修正方案：\n");
            for fix in &fixes {
                canonical_raw.push_str(&format!("- {}\n", fix));
            }
        }

        return Ok(ClaudeReviewPayload {
            verdict,
            summary,
            issues,
            fixes,
            raw_output: canonical_raw.trim().to_string(),
            reviewer: "claude".to_string(),
            duration_ms,
        });
    }

    if let Some(result_text) = envelope.get("result").and_then(Value::as_str) {
        return Ok(parse_plain_verdict_text(result_text, duration_ms));
    }

    Err(AppError::Claude(
        "Claude review output missing both `structured_output` and `result`.".to_string(),
    ))
}

pub async fn generate_plan(
    state: &ClaudeRuntimeState,
    merged_path: &str,
    custom_claude_path: Option<&str>,
    cwd: &str,
    goal: &str,
    existing_plan_md: Option<&str>,
) -> AppResult<ClaudePlanPayload> {
    let claude_bin = resolve_claude_binary_async(merged_path, custom_claude_path)
        .await
        .ok_or(AppError::ClaudeNotFound)?;
    let prompt = build_planning_prompt(goal, existing_plan_md);
    let stdout = state
        .run_claude_json(&claude_bin, merged_path, cwd, &prompt, PLAN_JSON_SCHEMA)
        .await?;
    parse_claude_plan_envelope(&stdout)
}

pub async fn review_step(
    state: &ClaudeRuntimeState,
    merged_path: &str,
    custom_claude_path: Option<&str>,
    req: &ClaudeReviewRequest,
) -> AppResult<ClaudeReviewPayload> {
    let claude_bin = resolve_claude_binary_async(merged_path, custom_claude_path)
        .await
        .ok_or(AppError::ClaudeNotFound)?;
    let prompt = build_review_prompt(req);
    let stdout = state
        .run_claude_json(&claude_bin, merged_path, &req.cwd, &prompt, REVIEW_JSON_SCHEMA)
        .await?;
    parse_claude_review_envelope(&stdout)
}

fn truncate_verify_output(text: &str, max_bytes: usize) -> (String, bool) {
    if text.len() <= max_bytes {
        return (text.to_string(), false);
    }
    let marker = "\n... [output truncated] ...\n";
    if max_bytes <= marker.len() + 64 {
        let mut end = max_bytes;
        while end > 0 && !text.is_char_boundary(end) {
            end -= 1;
        }
        return (text[..end].to_string(), true);
    }

    let budget = max_bytes - marker.len();
    let head_budget = budget / 3;
    let tail_budget = budget - head_budget;

    let mut head_end = head_budget.min(text.len());
    while head_end > 0 && !text.is_char_boundary(head_end) {
        head_end -= 1;
    }

    let mut tail_start = text.len().saturating_sub(tail_budget);
    while tail_start < text.len() && !text.is_char_boundary(tail_start) {
        tail_start += 1;
    }

    if head_end >= tail_start {
        return (text.to_string(), false);
    }

    (
        format!("{}{}{}", &text[..head_end], marker, &text[tail_start..]),
        true,
    )
}

fn validate_workspace_root(cwd: &str) -> AppResult<PathBuf> {
    let root = PathBuf::from(cwd.trim());
    if !root.is_dir() {
        return Err(AppError::InvalidPath(format!(
            "Workspace directory does not exist: {}",
            cwd
        )));
    }
    Ok(std::fs::canonicalize(&root).unwrap_or(root))
}

fn file_modified_ms(path: &Path) -> Option<u64> {
    std::fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
}

pub async fn read_workspace_plan(cwd: &str) -> AppResult<WorkflowPlanFileReadPayload> {
    let root = validate_workspace_root(cwd)?;
    let plan_path = root.join("PLAN.md");
    let plan_json_path = root.join(".pi-plan").join("plan.json");
    let path_str = plan_path.to_string_lossy().into_owned();
    let plan_json_path_str = plan_json_path.to_string_lossy().into_owned();

    let md_exists = plan_path.is_file();
    let json_exists = plan_json_path.is_file();

    let md_content = if md_exists {
        Some(tokio::fs::read_to_string(&plan_path).await?)
    } else {
        None
    };

    let json_content = if json_exists {
        tokio::fs::read_to_string(&plan_json_path).await.ok()
    } else {
        None
    };

    Ok(WorkflowPlanFileReadPayload {
        exists: md_exists,
        path: path_str,
        content: md_content,
        plan_json_exists: json_exists,
        plan_json_path: plan_json_path_str,
        plan_json_content: json_content,
        plan_md_modified_ms: if md_exists { file_modified_ms(&plan_path) } else { None },
        plan_json_modified_ms: if json_exists { file_modified_ms(&plan_json_path) } else { None },
    })
}

pub async fn write_workspace_plan(
    cwd: &str,
    markdown: &str,
    plan_json: &str,
) -> AppResult<WorkflowPlanFileWritePayload> {
    let root = validate_workspace_root(cwd)?;
    let plan_md_path = root.join("PLAN.md");
    let meta_dir = root.join(".pi-plan");
    let plan_json_path = meta_dir.join("plan.json");

    tokio::fs::write(&plan_md_path, markdown.as_bytes()).await?;
    tokio::fs::create_dir_all(&meta_dir).await?;
    tokio::fs::write(&plan_json_path, plan_json.as_bytes()).await?;

    Ok(WorkflowPlanFileWritePayload {
        plan_md_path: plan_md_path.to_string_lossy().into_owned(),
        plan_json_path: plan_json_path.to_string_lossy().into_owned(),
    })
}

pub async fn read_workspace_review_log(cwd: &str) -> AppResult<WorkflowReviewLogReadPayload> {
    let root = validate_workspace_root(cwd)?;
    let log_path = root.join(".pi-plan").join("review-log.json");
    let path_str = log_path.to_string_lossy().into_owned();

    if !log_path.is_file() {
        return Ok(WorkflowReviewLogReadPayload {
            exists: false,
            path: path_str,
            content: None,
        });
    }

    let content = tokio::fs::read_to_string(&log_path).await?;
    Ok(WorkflowReviewLogReadPayload {
        exists: true,
        path: path_str,
        content: Some(content),
    })
}

pub async fn write_workspace_review_log(cwd: &str, log_json: &str) -> AppResult<String> {
    let root = validate_workspace_root(cwd)?;
    let meta_dir = root.join(".pi-plan");
    let log_path = meta_dir.join("review-log.json");

    tokio::fs::create_dir_all(&meta_dir).await?;
    tokio::fs::write(&log_path, log_json.as_bytes()).await?;
    Ok(log_path.to_string_lossy().into_owned())
}

fn sanitize_commit_subject(step_id: &str, step_title: &str) -> String {
    let clean_id = step_id.trim();
    let clean_title: String = step_title
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let base = if clean_title.is_empty() {
        format!("chore(workflow): complete {}", clean_id)
    } else {
        format!("chore(workflow): complete {} - {}", clean_id, clean_title)
    };
    base.chars().take(72).collect()
}

async fn run_git_checked(cwd: &Path, args: &[&str]) -> AppResult<String> {
    let fut = Command::new("git")
        .arg("-C")
        .arg(cwd)
        .args(args)
        .kill_on_drop(true)
        .output();

    let output = timeout(Duration::from_secs(20), fut)
        .await
        .map_err(|_| AppError::Claude(format!("git {:?} timed out.", args)))?
        .map_err(|e| AppError::Claude(format!("Failed to run git: {}", e)))?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let detail = if !stderr.is_empty() { stderr } else { stdout };
        Err(AppError::Claude(format!(
            "git {} failed: {}",
            args.first().copied().unwrap_or("command"),
            detail
        )))
    }
}

pub async fn auto_commit_step(
    cwd: &str,
    step_id: &str,
    step_title: &str,
    plan_title: &str,
) -> AppResult<WorkflowAutoCommitPayload> {
    let root = validate_workspace_root(cwd)?;
    let subject = sanitize_commit_subject(step_id, step_title);

    let is_repo = run_git_capture(&root, &["rev-parse", "--is-inside-work-tree"])
        .await
        .map(|s| s.trim() == "true")
        .unwrap_or(false);

    if !is_repo {
        return Ok(WorkflowAutoCommitPayload {
            committed: false,
            commit_hash: None,
            message: subject,
            files_changed: 0,
            skipped_reason: Some("Workspace is not a Git repository.".to_string()),
        });
    }

    let status = run_git_capture(
        &root,
        &["status", "--porcelain", "--", ".", ":!PLAN.md", ":!.pi-plan"],
    )
    .await
    .unwrap_or_default();

    if status.trim().is_empty() {
        return Ok(WorkflowAutoCommitPayload {
            committed: false,
            commit_hash: None,
            message: subject,
            files_changed: 0,
            skipped_reason: Some("No workspace changes to commit.".to_string()),
        });
    }

    run_git_checked(&root, &["add", "-A", "--", ".", ":!PLAN.md", ":!.pi-plan"]).await?;

    let staged = run_git_capture(&root, &["diff", "--cached", "--name-only"])
        .await
        .unwrap_or_default();
    let files_changed = staged.lines().filter(|l| !l.trim().is_empty()).count();

    if files_changed == 0 {
        return Ok(WorkflowAutoCommitPayload {
            committed: false,
            commit_hash: None,
            message: subject,
            files_changed: 0,
            skipped_reason: Some("No staged changes to commit.".to_string()),
        });
    }

    let body = format!("Plan: {}", plan_title.trim());
    run_git_checked(&root, &["commit", "-m", &subject, "-m", &body]).await?;

    let hash = run_git_capture(&root, &["rev-parse", "--short", "HEAD"])
        .await
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    Ok(WorkflowAutoCommitPayload {
        committed: true,
        commit_hash: hash,
        message: subject,
        files_changed,
        skipped_reason: None,
    })
}

async fn run_git_capture(cwd: &Path, args: &[&str]) -> Option<String> {
    let fut = Command::new("git")
        .arg("-C")
        .arg(cwd)
        .args(args)
        .kill_on_drop(true)
        .output();

    match timeout(Duration::from_secs(10), fut).await {
        Ok(Ok(out)) if out.status.success() => {
            Some(String::from_utf8_lossy(&out.stdout).into_owned())
        }
        _ => None,
    }
}

pub async fn get_step_diff(cwd: &str) -> AppResult<WorkflowStepDiffPayload> {
    let root = validate_workspace_root(cwd)?;

    let is_repo = run_git_capture(&root, &["rev-parse", "--is-inside-work-tree"])
        .await
        .map(|s| s.trim() == "true")
        .unwrap_or(false);

    if !is_repo {
        return Ok(WorkflowStepDiffPayload {
            is_git_repo: false,
            status_summary: String::new(),
            diff_stat: String::new(),
            diff_text: String::new(),
            truncated: false,
        });
    }

    let status_summary = run_git_capture(&root, &["status", "--short", "--", ".", ":!PLAN.md", ":!.pi-plan"])
        .await
        .unwrap_or_default()
        .trim()
        .to_string();

    let has_head = run_git_capture(&root, &["rev-parse", "--verify", "HEAD"])
        .await
        .is_some();

    let diff_stat = if has_head {
        run_git_capture(&root, &["diff", "--stat", "HEAD", "--", ".", ":!PLAN.md", ":!.pi-plan"])
            .await
            .unwrap_or_default()
    } else {
        run_git_capture(&root, &["diff", "--stat", "--", ".", ":!PLAN.md", ":!.pi-plan"])
            .await
            .unwrap_or_default()
    }
    .trim()
    .to_string();

    let mut diff_text = if has_head {
        run_git_capture(&root, &["diff", "HEAD", "--", ".", ":!PLAN.md", ":!.pi-plan"])
            .await
            .unwrap_or_default()
    } else {
        run_git_capture(&root, &["diff", "--", ".", ":!PLAN.md", ":!.pi-plan"])
            .await
            .unwrap_or_default()
    };

    // Append brief preview for untracked files so newly created files are visible to Claude review
    let untracked = run_git_capture(
        &root,
        &[
            "ls-files",
            "--others",
            "--exclude-standard",
            "--",
            ".",
            ":!PLAN.md",
            ":!.pi-plan",
        ],
    )
    .await
    .unwrap_or_default();

    for rel in untracked.lines().map(str::trim).filter(|s| !s.is_empty()).take(10) {
        if diff_text.len() >= MAX_DIFF_BYTES {
            break;
        }
        let full = root.join(rel);
        if let Ok(bytes) = tokio::fs::read(&full).await {
            if !bytes.iter().take(4096).any(|&b| b == 0) {
                let text = String::from_utf8_lossy(&bytes);
                let snippet: String = text.chars().take(4000).collect();
                diff_text.push_str(&format!("\n--- /dev/null\n+++ b/{}\n{}\n", rel, snippet));
            }
        }
    }

    let mut truncated = false;
    if diff_text.len() > MAX_DIFF_BYTES {
        let mut end = MAX_DIFF_BYTES;
        while !diff_text.is_char_boundary(end) && end > 0 {
            end -= 1;
        }
        diff_text.truncate(end);
        diff_text.push_str("\n\n... [diff truncated at 48KB] ...");
        truncated = true;
    }

    Ok(WorkflowStepDiffPayload {
        is_git_repo: true,
        status_summary,
        diff_stat,
        diff_text,
        truncated,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_plan_prefers_structured_output() {
        let stdout = r#"{
            "type": "result",
            "is_error": false,
            "result": "ignored text",
            "structured_output": {
                "title": "Demo Plan",
                "goal": "Ship Stage 5",
                "steps": [
                    {
                        "id": "S1",
                        "title": "Step One",
                        "description": "Do thing",
                        "files": ["src/App.tsx"],
                        "acceptance": ["Works"]
                    }
                ]
            },
            "duration_ms": 1200
        }"#;

        let parsed = parse_claude_plan_envelope(stdout).expect("should parse structured_output");
        assert_eq!(parsed.plan_json["title"], "Demo Plan");
        assert_eq!(parsed.duration_ms, Some(1200));
    }

    #[test]
    fn parse_plan_falls_back_to_fenced_result_json() {
        let stdout = r#"{
            "type": "result",
            "is_error": false,
            "result": "Here is the plan:\n```json\n{\"title\":\"Fallback Plan\",\"goal\":\"Goal\",\"steps\":[{\"id\":\"S1\",\"title\":\"A\",\"description\":\"B\",\"files\":[],\"acceptance\":[]}]}\n```"
        }"#;

        let parsed = parse_claude_plan_envelope(stdout).expect("should fallback to result");
        assert_eq!(parsed.plan_json["title"], "Fallback Plan");
    }

    #[test]
    fn parse_review_prefers_structured_output_and_falls_back_to_verdict_text() {
        let structured = r#"{
            "type": "result",
            "is_error": false,
            "structured_output": {
                "verdict": "PASS",
                "summary": "所有驗收條件皆已達成。",
                "issues": [],
                "fixes": []
            }
        }"#;
        let p1 = parse_claude_review_envelope(structured).expect("structured review");
        assert_eq!(p1.verdict, "PASS");
        assert!(p1.issues.is_empty());

        let plain = r#"{
            "type": "result",
            "is_error": false,
            "result": "VERDICT: FAIL\n缺少錯誤處理。\n\n問題：\n- 未處理空路徑\n\n修正方案：\n- 回傳 InvalidPath"
        }"#;
        let p2 = parse_claude_review_envelope(plain).expect("plain verdict review");
        assert_eq!(p2.verdict, "FAIL");
        assert_eq!(p2.issues, vec!["未處理空路徑"]);
        assert_eq!(p2.fixes, vec!["回傳 InvalidPath"]);
    }

    #[test]
    fn extract_claude_candidates_handles_paths_and_shell_aliases() {
        let output = "\
/opt/homebrew/bin/claude
claude='/Users/demo/.claude/local/claude'
alias claude=\"/usr/local/bin/claude --dangerously-skip-permissions\"
claude is aliased to '/Users/demo/.local/bin/claude'
claude is /Users/demo/.bun/bin/claude
";
        let paths = extract_claude_candidates_from_shell_output(output);
        let strs: Vec<String> = paths
            .into_iter()
            .map(|p| p.to_string_lossy().into_owned())
            .collect();
        assert_eq!(
            strs,
            vec![
                "/opt/homebrew/bin/claude",
                "/Users/demo/.claude/local/claude",
                "/usr/local/bin/claude",
                "/Users/demo/.local/bin/claude",
                "/Users/demo/.bun/bin/claude",
            ]
        );
    }

    #[test]
    fn parse_semver_tuple_orders_versions_descending() {
        assert!(parse_semver_tuple("v22.14.0") > parse_semver_tuple("v20.19.1"));
        assert!(parse_semver_tuple("2.1.10-beta") > parse_semver_tuple("2.1.2"));
    }

    #[test]
    fn truncate_verify_output_preserves_head_and_tail_at_utf8_boundaries() {
        let sample = format!("{}{}{}", "開頭錯誤\n".repeat(40), "middle\n".repeat(200), "結尾摘要 PASS");
        let (out, truncated) = truncate_verify_output(&sample, 400);
        assert!(truncated);
        assert!(out.starts_with("開頭錯誤"));
        assert!(out.contains("[output truncated]"));
        assert!(out.ends_with("結尾摘要 PASS"));
    }

    #[test]
    fn build_review_prompt_includes_verify_result_when_present() {
        let req = ClaudeReviewRequest {
            cwd: "/tmp".to_string(),
            plan_title: "Stage 6".to_string(),
            plan_goal: "Verify + retry".to_string(),
            step_id: "S1".to_string(),
            step_title: "Add verify runner".to_string(),
            step_description: "Run verify command".to_string(),
            step_files: vec!["src/store/useWorkflowStore.ts".to_string()],
            step_acceptance: vec!["Exit code 0".to_string()],
            execution_summary: "Implemented".to_string(),
            diff_text: "+fn run() {}".to_string(),
            diff_stat: "1 file changed".to_string(),
            verify_command: Some("npm test".to_string()),
            verify_passed: Some(true),
            verify_output: Some("pass 12".to_string()),
        };
        let prompt = build_review_prompt(&req);
        assert!(prompt.contains("## Verification Command Result (PASSED)"));
        assert!(prompt.contains("Command: `npm test`"));
        assert!(prompt.contains("pass 12"));
    }

    #[test]
    fn sanitize_commit_subject_strips_newlines_and_caps_length() {
        let subject = sanitize_commit_subject(
            "S2",
            "Implement executor switching\nand long description that exceeds seventy two characters easily",
        );
        assert!(!subject.contains('\n'));
        assert!(subject.starts_with("chore(workflow): complete S2 - "));
        assert!(subject.chars().count() <= 72);
    }

    #[test]
    fn build_local_code_prompt_enforces_verdict_and_traditional_chinese() {
        let req = ClaudeReviewRequest {
            cwd: "/tmp".to_string(),
            plan_title: "Stage 8".to_string(),
            plan_goal: "Local-first review".to_string(),
            step_id: "S1".to_string(),
            step_title: "Add local review".to_string(),
            step_description: "Query LM Studio".to_string(),
            step_files: vec!["src-tauri/src/claude.rs".to_string()],
            step_acceptance: vec!["Returns VERDICT line 1".to_string()],
            execution_summary: "Added curl client".to_string(),
            diff_text: "+pub fn run_local_review() {}".to_string(),
            diff_stat: "1 file changed".to_string(),
            verify_command: Some("cargo test".to_string()),
            verify_passed: Some(true),
            verify_output: Some("ok".to_string()),
        };
        let (system, user) = build_local_code_prompt(&req);
        assert!(system.contains("VERDICT: PASS"));
        assert!(system.contains("VERDICT: FAIL"));
        assert!(system.contains("繁體中文"));
        assert!(user.contains("## Step S1: Add local review"));
        assert!(user.contains("Command: `cargo test`"));
    }

    #[test]
    fn parse_openai_chat_completion_review_handles_think_tags_and_verdict() {
        let body = r#"{
            "model": "google/gemma-4-12b-qat",
            "choices": [
                {
                    "message": {
                        "role": "assistant",
                        "content": "<think>checking diff...</think>\nVERDICT: FAIL\n缺少超時保護。\n\n問題：\n- 未處理 HTTP 500 回應\n\n修正方案：\n- 檢查 http_code 區間 200..300"
                    }
                }
            ]
        }"#;
        let parsed = parse_openai_chat_completion_review(body, "google/gemma-4-12b-qat", Some(420))
            .expect("should parse OpenAI completion");
        assert_eq!(parsed.verdict, "FAIL");
        assert_eq!(parsed.reviewer, "lmstudio:google/gemma-4-12b-qat");
        assert_eq!(parsed.issues, vec!["未處理 HTTP 500 回應"]);
        assert_eq!(parsed.fixes, vec!["檢查 http_code 區間 200..300"]);
        assert_eq!(parsed.duration_ms, Some(420));
    }

    #[tokio::test]
    async fn read_workspace_plan_returns_both_plan_md_and_plan_json() {
        let dir = std::env::temp_dir().join(format!(
            "luther_stage8_test_{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("create temp dir");
        let dir_str = dir.to_string_lossy().into_owned();

        write_workspace_plan(&dir_str, "# Plan: Test\n", "{\"version\":1}")
            .await
            .expect("write plan files");

        let read = read_workspace_plan(&dir_str)
            .await
            .expect("read plan files");
        assert!(read.exists);
        assert!(read.plan_json_exists);
        assert_eq!(read.content.as_deref(), Some("# Plan: Test\n"));
        assert_eq!(read.plan_json_content.as_deref(), Some("{\"version\":1}"));
        assert!(read.plan_md_modified_ms.is_some());
        assert!(read.plan_json_modified_ms.is_some());

        let _ = std::fs::remove_dir_all(&dir);
    }
}

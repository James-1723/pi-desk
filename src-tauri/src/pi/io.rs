use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{ChildStderr, ChildStdout};
use tokio::task::JoinHandle;

#[derive(Debug, Clone, Serialize)]
pub struct ParseErrorPayload {
    pub raw: String,
    pub error: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct StderrPayload {
    pub line: String,
}

/// Reads Pi RPC JSONL output from stdout strictly splitting on LF (0x0A) only.
/// This prevents U+2028/U+2029 inside JSON strings from corrupting record boundaries.
pub fn spawn_stdout_reader(stdout: ChildStdout, app: AppHandle) -> JoinHandle<()> {
    tokio::spawn(async move {
        let mut reader = BufReader::new(stdout);
        let mut buf = Vec::<u8>::with_capacity(8192);

        loop {
            buf.clear();
            match reader.read_until(b'\n', &mut buf).await {
                Ok(0) => break, // EOF
                Ok(_) => {
                    // Strip trailing LF and optional preceding CR
                    if buf.last() == Some(&b'\n') {
                        buf.pop();
                    }
                    if buf.last() == Some(&b'\r') {
                        buf.pop();
                    }
                    if buf.is_empty() {
                        continue;
                    }

                    let line = String::from_utf8_lossy(&buf);
                    match serde_json::from_str::<serde_json::Value>(&line) {
                        Ok(value) => {
                            let _ = app.emit("pi-rpc-event", value);
                        }
                        Err(err) => {
                            let _ = app.emit(
                                "pi-rpc-parse-error",
                                ParseErrorPayload {
                                    raw: line.into_owned(),
                                    error: err.to_string(),
                                },
                            );
                        }
                    }
                }
                Err(err) => {
                    let _ = app.emit(
                        "pi-stderr",
                        StderrPayload {
                            line: format!("[luther] stdout read error: {err}"),
                        },
                    );
                    break;
                }
            }
        }
    })
}

/// Reads diagnostic output from Pi's stderr line by line and forwards to the frontend LOG drawer.
pub fn spawn_stderr_reader(stderr: ChildStderr, app: AppHandle) -> JoinHandle<()> {
    tokio::spawn(async move {
        let mut reader = BufReader::new(stderr);
        let mut buf = Vec::<u8>::with_capacity(2048);

        loop {
            buf.clear();
            match reader.read_until(b'\n', &mut buf).await {
                Ok(0) => break,
                Ok(_) => {
                    if buf.last() == Some(&b'\n') {
                        buf.pop();
                    }
                    if buf.last() == Some(&b'\r') {
                        buf.pop();
                    }
                    let line = String::from_utf8_lossy(&buf).into_owned();
                    let _ = app.emit("pi-stderr", StderrPayload { line });
                }
                Err(err) => {
                    let _ = app.emit(
                        "pi-stderr",
                        StderrPayload {
                            line: format!("[luther] stderr read error: {err}"),
                        },
                    );
                    break;
                }
            }
        }
    })
}

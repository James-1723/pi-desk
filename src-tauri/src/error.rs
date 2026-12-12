use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("Pi executable not found in PATH or custom configuration")]
    PiNotFound,

    #[error("Pi process is not currently running")]
    ProcessNotRunning,

    #[error("Invalid JSON command payload: {0}")]
    InvalidJson(String),

    #[error("Invalid path: {0}")]
    InvalidPath(String),

    #[error("Failed to spawn Pi process: {0}")]
    SpawnFailed(String),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Store error: {0}")]
    Store(String),

    #[error("Unsupported image format: {0}")]
    UnsupportedImage(String),

    #[error("Workspace watcher error: {0}")]
    Watcher(String),

    #[error("Terminal error: {0}")]
    Terminal(String),

    #[error("Claude CLI executable not found in PATH or custom configuration")]
    ClaudeNotFound,

    #[error("Claude workflow error: {0}")]
    Claude(String),
}

impl AppError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::PiNotFound => "PI_NOT_FOUND",
            Self::ProcessNotRunning => "PROCESS_NOT_RUNNING",
            Self::InvalidJson(_) => "INVALID_JSON",
            Self::InvalidPath(_) => "INVALID_PATH",
            Self::SpawnFailed(_) => "SPAWN_FAILED",
            Self::Io(_) => "IO_ERROR",
            Self::Store(_) => "STORE_ERROR",
            Self::UnsupportedImage(_) => "UNSUPPORTED_IMAGE",
            Self::Watcher(_) => "WATCHER_ERROR",
            Self::Terminal(_) => "TERMINAL_ERROR",
            Self::ClaudeNotFound => "CLAUDE_NOT_FOUND",
            Self::Claude(_) => "CLAUDE_ERROR",
        }
    }
}

#[derive(Serialize)]
struct SerializedError<'a> {
    code: &'a str,
    message: String,
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        let payload = SerializedError {
            code: self.code(),
            message: self.to_string(),
        };
        payload.serialize(serializer)
    }
}

pub type AppResult<T> = Result<T, AppError>;

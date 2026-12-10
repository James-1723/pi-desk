use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::process::Command;
use tokio::time::timeout;

#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;

pub const SETTINGS_STORE_FILE: &str = "luther-settings.json";
pub const CUSTOM_PI_PATH_KEY: &str = "custom_pi_path";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PiPathInfo {
    pub path: Option<String>,
    pub custom_path: Option<String>,
    pub merged_path: String,
}

#[derive(Debug, Clone)]
pub struct CachedPathState {
    pub merged_path: String,
    pub resolved_pi: Option<PathBuf>,
    pub custom_pi_path: Option<String>,
}

/// Captures the user's login-shell PATH by running `$SHELL -ilc 'printf "%s" "$PATH"'`
/// with a strict 3-second timeout so packaged macOS .app bundles inherit nvm/fnm/volta/asdf.
async fn capture_login_shell_path() -> Option<String> {
    let shell = std::env::var("SHELL")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "/bin/zsh".to_string());

    let fut = Command::new(&shell)
        .args(["-ilc", r#"printf "%s" "$PATH""#])
        .kill_on_drop(true)
        .output();

    match timeout(Duration::from_secs(3), fut).await {
        Ok(Ok(output)) if output.status.success() => {
            let raw = String::from_utf8_lossy(&output.stdout).trim().to_string();
            // Interactive shells occasionally print banner lines before printf; take the last line containing ':'
            let candidate = raw
                .lines()
                .rev()
                .find(|line| line.contains(':'))
                .unwrap_or(raw.as_str())
                .trim();
            if candidate.is_empty() {
                None
            } else {
                Some(candidate.to_string())
            }
        }
        _ => None,
    }
}

/// Parses a semver-like folder name such as `v22.14.0` into `(major, minor, patch)` for sorting.
fn parse_node_version(name: &str) -> (u64, u64, u64) {
    let trimmed = name.strip_prefix('v').unwrap_or(name);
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

/// Expands `~/.nvm/versions/node/*/bin` sorted descending by Node version (newest first).
fn discover_nvm_node_bins(home: &Path) -> Vec<PathBuf> {
    let versions_dir = home.join(".nvm").join("versions").join("node");
    let Ok(entries) = std::fs::read_dir(versions_dir) else {
        return Vec::new();
    };

    let mut versioned: Vec<((u64, u64, u64), PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            let bin_dir = path.join("bin");
            if bin_dir.is_dir() {
                let name = entry.file_name().to_string_lossy().into_owned();
                versioned.push((parse_node_version(&name), bin_dir));
            }
        }
    }

    versioned.sort_by(|a, b| b.0.cmp(&a.0));
    versioned.into_iter().map(|(_, p)| p).collect()
}

/// Builds the merged PATH string combining login-shell PATH, macOS fallback paths,
/// nvm latest version bin directories, and current process PATH.
pub async fn build_merged_path() -> String {
    let mut seen = HashSet::<String>::new();
    let mut dirs = Vec::<String>::new();

    let mut push_dir = |dir: String| {
        let trimmed = dir.trim();
        if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
            dirs.push(trimmed.to_string());
        }
    };

    if let Some(shell_path) = capture_login_shell_path().await {
        for segment in shell_path.split(':') {
            push_dir(segment.to_string());
        }
    }

    // Explicit macOS fallback paths
    push_dir("/opt/homebrew/bin".to_string());
    push_dir("/usr/local/bin".to_string());

    if let Ok(home_str) = std::env::var("HOME") {
        let home = PathBuf::from(&home_str);
        push_dir(home.join(".volta").join("bin").to_string_lossy().into_owned());
        push_dir(home.join(".local").join("bin").to_string_lossy().into_owned());
        for nvm_bin in discover_nvm_node_bins(&home) {
            push_dir(nvm_bin.to_string_lossy().into_owned());
        }
    }

    if let Ok(current_path) = std::env::var("PATH") {
        for segment in current_path.split(':') {
            push_dir(segment.to_string());
        }
    }

    dirs.join(":")
}

pub fn is_executable_file(path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        (meta.permissions().mode() & 0o111) != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

/// Resolves the `pi` binary path, checking custom path first, then searching `merged_path`.
pub fn find_pi_binary(merged_path: &str, custom_path: Option<&str>) -> Option<PathBuf> {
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
        let candidate = Path::new(dir).join("pi");
        if is_executable_file(&candidate) {
            return Some(candidate);
        }
    }

    None
}

pub fn expand_tilde(input: &str) -> PathBuf {
    if let (Some(rest), Ok(home)) = (input.strip_prefix("~/"), std::env::var("HOME")) {
        return PathBuf::from(home).join(rest);
    }
    PathBuf::from(input)
}

pub async fn resolve_pi_state(custom_path: Option<String>) -> CachedPathState {
    let merged_path = build_merged_path().await;
    let resolved_pi = find_pi_binary(&merged_path, custom_path.as_deref());
    CachedPathState {
        merged_path,
        resolved_pi,
        custom_pi_path: custom_path,
    }
}

impl CachedPathState {
    pub fn to_info(&self) -> PiPathInfo {
        PiPathInfo {
            path: self
                .resolved_pi
                .as_ref()
                .map(|p| p.to_string_lossy().into_owned()),
            custom_path: self.custom_pi_path.clone(),
            merged_path: self.merged_path.clone(),
        }
    }
}

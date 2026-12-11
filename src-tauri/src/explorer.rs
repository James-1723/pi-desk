use crate::error::{AppError, AppResult};
use ignore::WalkBuilder;
use notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{new_debouncer, DebounceEventResult, Debouncer};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncReadExt;

const MAX_TREE_DEPTH: usize = 8;
const MAX_TREE_ENTRIES: usize = 4_000;
const MAX_PREVIEW_BYTES: usize = 512 * 1024;
const BINARY_SNIFF_BYTES: usize = 8 * 1024;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileTreeNode {
    pub name: String,
    pub path: String,
    pub relative_path: String,
    pub is_dir: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<FileTreeNode>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadFilePayload {
    pub path: String,
    pub relative_path: String,
    pub content: String,
    pub language: String,
    pub size_bytes: u64,
    pub line_count: usize,
    pub is_binary: bool,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceFsChangedPayload {
    pub cwd: String,
}

struct ActiveWatcher {
    cwd: String,
    _debouncer: Debouncer<RecommendedWatcher>,
}

pub struct WorkspaceWatcherState {
    inner: Mutex<Option<ActiveWatcher>>,
}

impl Default for WorkspaceWatcherState {
    fn default() -> Self {
        Self::new()
    }
}

impl WorkspaceWatcherState {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(None),
        }
    }

    pub fn stop(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            *guard = None;
        }
    }

    pub fn watch(&self, app: &AppHandle, cwd: String) -> AppResult<()> {
        let root = PathBuf::from(cwd.trim());
        if !root.is_dir() {
            return Err(AppError::InvalidPath(format!(
                "Workspace directory does not exist: {}",
                cwd
            )));
        }
        let canonical_root = std::fs::canonicalize(&root).unwrap_or(root);
        let canonical_str = canonical_root.to_string_lossy().into_owned();

        let mut guard = self
            .inner
            .lock()
            .map_err(|_| AppError::Watcher("Watcher lock poisoned".to_string()))?;

        if let Some(existing) = guard.as_ref() {
            if existing.cwd == canonical_str {
                return Ok(());
            }
        }

        // Drop previous watcher before creating the new one
        *guard = None;

        let app_handle = app.clone();
        let emit_cwd = cwd.clone();
        let watch_root = canonical_root.clone();

        let mut debouncer = new_debouncer(
            Duration::from_millis(300),
            move |res: DebounceEventResult| {
                let Ok(events) = res else {
                    return;
                };
                let relevant = events
                    .iter()
                    .any(|ev| is_relevant_fs_event(&watch_root, &ev.path));
                if relevant {
                    let _ = app_handle.emit(
                        "workspace-fs-changed",
                        WorkspaceFsChangedPayload {
                            cwd: emit_cwd.clone(),
                        },
                    );
                }
            },
        )
        .map_err(|e| AppError::Watcher(e.to_string()))?;

        debouncer
            .watcher()
            .watch(&canonical_root, RecursiveMode::Recursive)
            .map_err(|e| AppError::Watcher(e.to_string()))?;

        *guard = Some(ActiveWatcher {
            cwd: canonical_str,
            _debouncer: debouncer,
        });

        Ok(())
    }
}

fn is_relevant_fs_event(root: &Path, event_path: &Path) -> bool {
    let rel = event_path.strip_prefix(root).unwrap_or(event_path);
    let mut components = rel.components().filter_map(|c| match c {
        Component::Normal(os) => os.to_str(),
        _ => None,
    });

    let Some(first) = components.next() else {
        return true;
    };

    if first == "node_modules" || first == "target" || first == ".DS_Store" {
        return false;
    }

    if first == ".git" {
        // React only to index / HEAD / refs updates so git status stays live without object churn
        return match components.next() {
            Some("index") | Some("HEAD") | Some("MERGE_HEAD") | Some("refs") => true,
            _ => false,
        };
    }

    true
}

fn to_forward_slash(path: &Path) -> String {
    path.components()
        .filter_map(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("/")
}

struct TreeBuilderNode {
    name: String,
    path: String,
    relative_path: String,
    is_dir: bool,
    size: Option<u64>,
    children: BTreeMap<String, TreeBuilderNode>,
}

impl TreeBuilderNode {
    fn into_file_tree_node(self) -> FileTreeNode {
        let children = if self.is_dir {
            let mut list: Vec<FileTreeNode> = self
                .children
                .into_values()
                .map(TreeBuilderNode::into_file_tree_node)
                .collect();
            sort_nodes(&mut list);
            Some(list)
        } else {
            None
        };

        FileTreeNode {
            name: self.name,
            path: self.path,
            relative_path: self.relative_path,
            is_dir: self.is_dir,
            size: self.size,
            children,
        }
    }
}

fn sort_nodes(nodes: &mut [FileTreeNode]) {
    nodes.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.name.cmp(&b.name))
    });
}

fn should_skip_entry(name: &str) -> bool {
    matches!(name, ".git" | "node_modules" | "target" | ".DS_Store")
}

/// Lists workspace files & directories respecting `.gitignore` via `ignore::WalkBuilder`.
pub fn list_workspace_tree(cwd: &str, show_hidden: bool) -> AppResult<Vec<FileTreeNode>> {
    let root = PathBuf::from(cwd.trim());
    if !root.is_dir() {
        return Err(AppError::InvalidPath(format!(
            "Workspace directory does not exist: {}",
            cwd
        )));
    }

    let mut root_children: BTreeMap<String, TreeBuilderNode> = BTreeMap::new();
    let mut count = 0usize;

    let walker = WalkBuilder::new(&root)
        .hidden(!show_hidden)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .ignore(true)
        .parents(true)
        .max_depth(Some(MAX_TREE_DEPTH))
        .filter_entry(|entry| {
            if entry.depth() == 0 {
                return true;
            }
            let name = entry.file_name().to_string_lossy();
            !should_skip_entry(&name)
        })
        .build();

    for result in walker {
        if count >= MAX_TREE_ENTRIES {
            break;
        }
        let Ok(entry) = result else {
            continue;
        };
        if entry.depth() == 0 {
            continue;
        }
        let entry_path = entry.path();
        let Ok(rel) = entry_path.strip_prefix(&root) else {
            continue;
        };

        let parts: Vec<String> = rel
            .components()
            .filter_map(|c| match c {
                Component::Normal(os) => Some(os.to_string_lossy().into_owned()),
                _ => None,
            })
            .collect();
        if parts.is_empty() {
            continue;
        }

        let is_dir = entry.file_type().is_some_and(|ft| ft.is_dir());
        let size = if is_dir {
            None
        } else {
            entry.metadata().ok().map(|m| m.len())
        };

        count += 1;

        let mut current_map = &mut root_children;
        let mut built_rel = PathBuf::new();

        for (idx, part) in parts.iter().enumerate() {
            built_rel.push(part);
            let is_last = idx + 1 == parts.len();
            let node_is_dir = if is_last { is_dir } else { true };
            let abs_path = root.join(&built_rel);
            let rel_str = to_forward_slash(&built_rel);

            let node = current_map.entry(part.clone()).or_insert_with(|| TreeBuilderNode {
                name: part.clone(),
                path: abs_path.to_string_lossy().into_owned(),
                relative_path: rel_str,
                is_dir: node_is_dir,
                size: if is_last { size } else { None },
                children: BTreeMap::new(),
            });

            if is_last {
                node.is_dir = is_dir;
                node.size = size;
            }
            current_map = &mut node.children;
        }
    }

    let mut nodes: Vec<FileTreeNode> = root_children
        .into_values()
        .map(TreeBuilderNode::into_file_tree_node)
        .collect();
    sort_nodes(&mut nodes);
    Ok(nodes)
}

/// Parses `git status --porcelain=v1 -uall` output into a map of relative path -> status code.
pub fn parse_git_status_porcelain(output: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();

    for line in output.lines() {
        if line.len() < 4 {
            continue;
        }
        let xy = &line[..2];
        let raw_path = line[3..].trim();
        if raw_path.is_empty() {
            continue;
        }

        // Handle renamed paths ("old -> new") and quoted paths
        let target = raw_path
            .rsplit_once(" -> ")
            .map(|(_, new_p)| new_p)
            .unwrap_or(raw_path)
            .trim_matches('"')
            .replace('\\', "/");

        let status = match xy {
            "??" => "U",
            "DD" | "AU" | "UD" | "UA" | "DU" | "AA" | "UU" => "C",
            _ if xy.contains('R') => "R",
            _ if xy.contains('D') => "D",
            _ if xy.contains('A') => "A",
            _ if xy.contains('M') => "M",
            _ => continue,
        };

        map.insert(target, status.to_string());
    }

    map
}

pub async fn get_git_status(cwd: &str) -> AppResult<HashMap<String, String>> {
    let root = PathBuf::from(cwd.trim());
    if !root.is_dir() {
        return Ok(HashMap::new());
    }

    let output = tokio::process::Command::new("git")
        .arg("-C")
        .arg(&root)
        .args(["status", "--porcelain=v1", "-uall"])
        .output()
        .await;

    let Ok(out) = output else {
        return Ok(HashMap::new());
    };
    if !out.status.success() {
        return Ok(HashMap::new());
    }

    let stdout = String::from_utf8_lossy(&out.stdout);
    Ok(parse_git_status_porcelain(&stdout))
}

pub fn infer_language_from_path(path: &Path) -> &'static str {
    if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
        let lower = name.to_ascii_lowercase();
        match lower.as_str() {
            "dockerfile" => return "dockerfile",
            "makefile" => return "makefile",
            ".gitignore" | ".env" | ".env.local" | ".env.example" => return "bash",
            _ => {}
        }
    }

    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("ts" | "mts" | "cts") => "typescript",
        Some("tsx") => "tsx",
        Some("js" | "mjs" | "cjs") => "javascript",
        Some("jsx") => "jsx",
        Some("rs") => "rust",
        Some("json" | "jsonc") => "json",
        Some("toml") => "toml",
        Some("yaml" | "yml") => "yaml",
        Some("md" | "mdx") => "markdown",
        Some("css" | "scss") => "css",
        Some("html" | "htm" | "svg" | "xml") => "html",
        Some("sh" | "bash" | "zsh") => "bash",
        Some("py" | "pyi") => "python",
        Some("diff" | "patch") => "diff",
        _ => "text",
    }
}

pub async fn read_workspace_file(cwd: &str, path: &str) -> AppResult<ReadFilePayload> {
    let root = PathBuf::from(cwd.trim());
    let requested = PathBuf::from(path.trim());

    let canonical_root = tokio::fs::canonicalize(&root)
        .await
        .map_err(|_| AppError::InvalidPath(format!("Invalid workspace root: {}", cwd)))?;
    let canonical_file = tokio::fs::canonicalize(&requested)
        .await
        .map_err(|_| AppError::InvalidPath(format!("File not found: {}", path)))?;

    if !canonical_file.starts_with(&canonical_root) {
        return Err(AppError::InvalidPath(
            "Requested file is outside the active workspace directory".to_string(),
        ));
    }

    let meta = tokio::fs::metadata(&canonical_file).await?;
    if !meta.is_file() {
        return Err(AppError::InvalidPath(format!(
            "Path is not a regular file: {}",
            path
        )));
    }

    let size_bytes = meta.len();
    let rel_path = canonical_file
        .strip_prefix(&canonical_root)
        .map(to_forward_slash)
        .unwrap_or_else(|_| path.to_string());
    let language = infer_language_from_path(&canonical_file).to_string();

    let file = tokio::fs::File::open(&canonical_file).await?;
    let to_read = usize::try_from(size_bytes)
        .unwrap_or(MAX_PREVIEW_BYTES)
        .min(MAX_PREVIEW_BYTES + 1);
    let mut buf = Vec::with_capacity(to_read);
    file.take((MAX_PREVIEW_BYTES + 1) as u64)
        .read_to_end(&mut buf)
        .await?;

    let truncated = buf.len() > MAX_PREVIEW_BYTES;
    if truncated {
        buf.truncate(MAX_PREVIEW_BYTES);
    }

    let sniff_len = buf.len().min(BINARY_SNIFF_BYTES);
    let is_binary = buf[..sniff_len].contains(&0);

    if is_binary {
        return Ok(ReadFilePayload {
            path: path.to_string(),
            relative_path: rel_path,
            content: String::new(),
            language,
            size_bytes,
            line_count: 0,
            is_binary: true,
            truncated: false,
        });
    }

    let content = String::from_utf8_lossy(&buf).into_owned();
    let line_count = if content.is_empty() {
        0
    } else {
        content.lines().count()
    };

    Ok(ReadFilePayload {
        path: path.to_string(),
        relative_path: rel_path,
        content,
        language,
        size_bytes,
        line_count,
        is_binary: false,
        truncated,
    })
}

pub fn reveal_in_finder(path: &str) -> AppResult<()> {
    let target = PathBuf::from(path.trim());
    if !target.exists() {
        return Err(AppError::InvalidPath(format!(
            "Path does not exist: {}",
            path
        )));
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(&target)
            .spawn()?;
        Ok(())
    }

    #[cfg(target_os = "linux")]
    {
        let dir = if target.is_dir() {
            target.as_path()
        } else {
            target.parent().unwrap_or(target.as_path())
        };
        std::process::Command::new("xdg-open").arg(dir).spawn()?;
        Ok(())
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", target.display()))
            .spawn()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn parses_git_porcelain_statuses() {
        let sample = concat!(
            " M src/App.tsx\n",
            "A  src/store/useExplorerStore.ts\n",
            "?? docs/new-note.md\n",
            " D old/removed.ts\n",
            "R  src/old.ts -> src/new.ts\n",
            "UU src/conflict.ts\n",
        );
        let map = parse_git_status_porcelain(sample);
        assert_eq!(map.get("src/App.tsx").map(String::as_str), Some("M"));
        assert_eq!(
            map.get("src/store/useExplorerStore.ts").map(String::as_str),
            Some("A")
        );
        assert_eq!(map.get("docs/new-note.md").map(String::as_str), Some("U"));
        assert_eq!(map.get("old/removed.ts").map(String::as_str), Some("D"));
        assert_eq!(map.get("src/new.ts").map(String::as_str), Some("R"));
        assert_eq!(map.get("src/conflict.ts").map(String::as_str), Some("C"));
    }

    #[test]
    fn lists_tree_sorted_and_respects_gitignore() {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let tmp = std::env::temp_dir().join(format!("luther-explorer-test-{}", nonce));
        std::fs::create_dir_all(tmp.join(".git")).unwrap();
        std::fs::create_dir_all(tmp.join("src")).unwrap();
        std::fs::create_dir_all(tmp.join("node_modules/pkg")).unwrap();
        std::fs::write(tmp.join(".gitignore"), "ignored.log\n").unwrap();
        std::fs::write(tmp.join("ignored.log"), "secret").unwrap();
        std::fs::write(tmp.join("README.md"), "# hi").unwrap();
        std::fs::write(tmp.join("src/main.ts"), "export const x = 1;\n").unwrap();
        std::fs::write(tmp.join("node_modules/pkg/index.js"), "module.exports = {}").unwrap();

        let nodes = list_workspace_tree(tmp.to_str().unwrap(), false).unwrap();
        assert_eq!(nodes.len(), 2);
        assert_eq!(nodes[0].name, "src");
        assert!(nodes[0].is_dir);
        assert_eq!(nodes[1].name, "README.md");
        assert!(!nodes[1].is_dir);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    async fn reads_text_and_detects_binary_and_blocks_traversal() {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let tmp = std::env::temp_dir().join(format!("luther-read-test-{}", nonce));
        std::fs::create_dir_all(&tmp).unwrap();
        let text_file = tmp.join("hello.rs");
        let bin_file = tmp.join("blob.bin");
        std::fs::write(&text_file, "fn main() {\n    println!(\"ok\");\n}\n").unwrap();
        std::fs::write(&bin_file, [0u8, 1, 2, 3, 255]).unwrap();

        let res = read_workspace_file(tmp.to_str().unwrap(), text_file.to_str().unwrap())
            .await
            .unwrap();
        assert!(!res.is_binary);
        assert_eq!(res.language, "rust");
        assert_eq!(res.line_count, 3);
        assert_eq!(res.relative_path, "hello.rs");

        let bin_res = read_workspace_file(tmp.to_str().unwrap(), bin_file.to_str().unwrap())
            .await
            .unwrap();
        assert!(bin_res.is_binary);
        assert!(bin_res.content.is_empty());

        let _ = std::fs::remove_dir_all(&tmp);
    }
}

use crate::error::{AppError, AppResult};
use crate::pi::path::expand_tilde;
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_SESSION_BYTES: u64 = 20 * 1024 * 1024;
const MAX_ALL_SCOPE_FILES: usize = 500;
const MAX_PREVIEW_CHARS: usize = 140;
const MAX_SEARCH_CHARS: usize = 4096;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummary {
    pub id: String,
    pub file_path: String,
    pub file_name: String,
    pub cwd: String,
    pub name: Option<String>,
    pub first_user_message: Option<String>,
    pub last_message_preview: Option<String>,
    pub search_text: String,
    pub created_at: String,
    pub updated_at: i64,
    pub message_count: usize,
    pub user_message_count: usize,
    pub assistant_message_count: usize,
    pub tool_call_count: usize,
    pub entry_count: usize,
    pub branch_count: usize,
    pub model: Option<String>,
    pub provider: Option<String>,
    pub total_tokens: u64,
    pub total_cost: f64,
    pub size_bytes: u64,
    pub version: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionListPayload {
    pub sessions_dir: String,
    pub scope: String,
    pub sessions: Vec<SessionSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionTreeNodeValue {
    pub entry: Value,
    pub children: Vec<SessionTreeNodeValue>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label_timestamp: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionDetailPayload {
    pub summary: SessionSummary,
    pub parent_session: Option<String>,
    pub entries: Vec<Value>,
    pub tree: Vec<SessionTreeNodeValue>,
    pub leaf_id: Option<String>,
    pub skipped_lines: usize,
}

pub fn resolve_sessions_root() -> PathBuf {
    if let Ok(agent_dir) = std::env::var("PI_CODING_AGENT_DIR") {
        let trimmed = agent_dir.trim();
        if !trimmed.is_empty() {
            return expand_tilde(trimmed).join("sessions");
        }
    }
    expand_tilde("~/.pi/agent/sessions")
}

fn resolve_legacy_sessions_root() -> Option<PathBuf> {
    let legacy = expand_tilde("~/.pi/sessions");
    if legacy.is_dir() {
        Some(legacy)
    } else {
        None
    }
}

/// Encodes a working directory into Pi's `--<encoded-cwd>--` folder name.
pub fn encode_pi_session_dir(cwd: &str) -> String {
    let mut s = cwd.trim();
    if s.len() > 1 {
        s = s.trim_end_matches(['/', '\\']);
        if s.is_empty() {
            s = "/";
        }
    }
    if let Some(rest) = s.strip_prefix('/').or_else(|| s.strip_prefix('\\')) {
        s = rest;
    }
    let encoded: String = s
        .chars()
        .map(|ch| match ch {
            '/' | '\\' | ':' => '-',
            _ => ch,
        })
        .collect();
    format!("--{}--", encoded)
}

fn days_from_civil(year: i64, month: u32, day: u32) -> i64 {
    let y = year - if month <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let m = month as i64;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + (day as i64) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    (year, m as u32, d as u32)
}

pub fn epoch_ms_to_iso8601(epoch_ms: i64) -> String {
    let secs = epoch_ms.div_euclid(1000);
    let millis = epoch_ms.rem_euclid(1000);
    let days = secs.div_euclid(86_400);
    let rem_secs = secs.rem_euclid(86_400);
    let hour = rem_secs / 3_600;
    let minute = (rem_secs % 3_600) / 60;
    let second = rem_secs % 60;
    let (year, month, day) = civil_from_days(days);
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z",
        year, month, day, hour, minute, second, millis
    )
}

/// Parses an ISO-8601 timestamp (`YYYY-MM-DDTHH:MM:SS(.fff)?(Z|±HH:MM)`) to epoch milliseconds.
pub fn parse_iso8601_to_epoch_ms(raw: &str) -> Option<i64> {
    let s = raw.trim();
    if s.len() < 19 {
        return None;
    }
    let bytes = s.as_bytes();
    if bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    if bytes[10] != b'T' && bytes[10] != b't' && bytes[10] != b' ' {
        return None;
    }
    if bytes[13] != b':' || bytes[16] != b':' {
        return None;
    }

    let year: i64 = s.get(0..4)?.parse().ok()?;
    let month: u32 = s.get(5..7)?.parse().ok()?;
    let day: u32 = s.get(8..10)?.parse().ok()?;
    let hour: i64 = s.get(11..13)?.parse().ok()?;
    let minute: i64 = s.get(14..16)?.parse().ok()?;
    let second: i64 = s.get(17..19)?.parse().ok()?;

    if !(1..=12).contains(&month)
        || !(1..=31).contains(&day)
        || !(0..=23).contains(&hour)
        || !(0..=59).contains(&minute)
        || !(0..=60).contains(&second)
    {
        return None;
    }

    let mut rest = s.get(19..)?;
    let mut millis: i64 = 0;

    if let Some(after_dot) = rest.strip_prefix('.') {
        let frac_len = after_dot
            .bytes()
            .take_while(|b| b.is_ascii_digit())
            .count();
        if frac_len == 0 {
            return None;
        }
        let frac_str = &after_dot[..frac_len];
        let mut ms_buf = [b'0'; 3];
        for (idx, b) in frac_str.bytes().take(3).enumerate() {
            ms_buf[idx] = b;
        }
        millis = std::str::from_utf8(&ms_buf).ok()?.parse::<i64>().ok()?;
        rest = &after_dot[frac_len..];
    }

    let offset_secs: i64 = if rest.is_empty() || rest.eq_ignore_ascii_case("Z") {
        0
    } else if let Some(sign) = rest.chars().next().filter(|c| *c == '+' || *c == '-') {
        let tz = &rest[1..];
        let (tz_h, tz_m) = if let Some((h, m)) = tz.split_once(':') {
            (h.parse::<i64>().ok()?, m.parse::<i64>().ok()?)
        } else if tz.len() == 4 {
            (
                tz.get(0..2)?.parse::<i64>().ok()?,
                tz.get(2..4)?.parse::<i64>().ok()?,
            )
        } else if tz.len() == 2 {
            (tz.parse::<i64>().ok()?, 0)
        } else {
            return None;
        };
        if !(0..=23).contains(&tz_h) || !(0..=59).contains(&tz_m) {
            return None;
        }
        let total = tz_h * 3_600 + tz_m * 60;
        if sign == '+' {
            total
        } else {
            -total
        }
    } else {
        return None;
    };

    let days = days_from_civil(year, month, day);
    let utc_secs = days * 86_400 + hour * 3_600 + minute * 60 + second - offset_secs;
    Some(utc_secs * 1_000 + millis)
}

fn system_time_to_epoch_ms(time: SystemTime) -> i64 {
    match time.duration_since(UNIX_EPOCH) {
        Ok(dur) => dur.as_millis() as i64,
        Err(err) => -(err.duration().as_millis() as i64),
    }
}

fn collapse_and_truncate(raw: &str, max_chars: usize) -> Option<String> {
    let mut out = String::new();
    let mut prev_space = true;
    for ch in raw.chars() {
        if ch.is_whitespace() {
            if !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(ch);
            prev_space = false;
        }
        if out.chars().count() > max_chars + 1 {
            break;
        }
    }
    let trimmed = out.trim();
    if trimmed.is_empty() {
        return None;
    }
    let count = trimmed.chars().count();
    if count <= max_chars {
        Some(trimmed.to_string())
    } else {
        let prefix: String = trimmed.chars().take(max_chars.saturating_sub(1)).collect();
        Some(format!("{}…", prefix.trim_end()))
    }
}

fn append_search_snippet(buf: &mut String, snippet: &str) {
    if buf.len() >= MAX_SEARCH_CHARS {
        return;
    }
    let collapsed: String = snippet
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if collapsed.is_empty() {
        return;
    }
    if !buf.is_empty() {
        buf.push(' ');
    }
    let remaining = MAX_SEARCH_CHARS.saturating_sub(buf.len());
    for ch in collapsed.to_lowercase().chars() {
        if buf.len() + ch.len_utf8() > MAX_SEARCH_CHARS || remaining == 0 {
            break;
        }
        buf.push(ch);
    }
}

fn extract_message_text(msg: &Value) -> String {
    let Some(content) = msg.get("content") else {
        return String::new();
    };
    if let Some(s) = content.as_str() {
        return s.to_string();
    }
    if let Some(arr) = content.as_array() {
        let mut parts: Vec<String> = Vec::new();
        for item in arr {
            if item.get("type").and_then(Value::as_str) == Some("text") {
                if let Some(txt) = item.get("text").and_then(Value::as_str) {
                    if !txt.trim().is_empty() {
                        parts.push(txt.to_string());
                    }
                }
            }
        }
        return parts.join(" ");
    }
    String::new()
}

fn count_tree_leaves(nodes: &[SessionTreeNodeValue]) -> usize {
    let mut leaves = 0;
    for node in nodes {
        if node.children.is_empty() {
            leaves += 1;
        } else {
            leaves += count_tree_leaves(&node.children);
        }
    }
    leaves
}

fn build_tree_node(
    idx: usize,
    entries: &[Value],
    children_map: &[Vec<usize>],
    labels_by_id: &HashMap<String, String>,
    label_timestamps_by_id: &HashMap<String, String>,
    visited: &mut HashSet<usize>,
) -> Option<SessionTreeNodeValue> {
    if !visited.insert(idx) {
        return None;
    }
    let entry = entries.get(idx)?.clone();
    let entry_id = entry
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();

    let mut children = Vec::new();
    if let Some(child_indices) = children_map.get(idx) {
        for &child_idx in child_indices {
            if let Some(child_node) = build_tree_node(
                child_idx,
                entries,
                children_map,
                labels_by_id,
                label_timestamps_by_id,
                visited,
            ) {
                children.push(child_node);
            }
        }
    }

    Some(SessionTreeNodeValue {
        entry,
        children,
        label: labels_by_id.get(&entry_id).cloned(),
        label_timestamp: label_timestamps_by_id.get(&entry_id).cloned(),
    })
}

fn build_session_tree(
    entries: &[Value],
    labels_by_id: &HashMap<String, String>,
    label_timestamps_by_id: &HashMap<String, String>,
) -> Vec<SessionTreeNodeValue> {
    if entries.is_empty() {
        return Vec::new();
    }

    let mut id_to_idx: HashMap<String, usize> = HashMap::with_capacity(entries.len());
    for (idx, entry) in entries.iter().enumerate() {
        if let Some(id) = entry.get("id").and_then(Value::as_str) {
            if !id.is_empty() {
                id_to_idx.entry(id.to_string()).or_insert(idx);
            }
        }
    }

    let mut children_map: Vec<Vec<usize>> = vec![Vec::new(); entries.len()];
    let mut roots: Vec<usize> = Vec::new();

    for (idx, entry) in entries.iter().enumerate() {
        let parent_id = entry.get("parentId").and_then(Value::as_str);
        if let Some(pid) = parent_id {
            if let Some(&parent_idx) = id_to_idx.get(pid) {
                if parent_idx != idx {
                    children_map[parent_idx].push(idx);
                    continue;
                }
            }
        }
        roots.push(idx);
    }

    let mut visited = HashSet::with_capacity(entries.len());
    let mut tree = Vec::new();
    for root_idx in roots {
        if let Some(node) = build_tree_node(
            root_idx,
            entries,
            &children_map,
            labels_by_id,
            label_timestamps_by_id,
            &mut visited,
        ) {
            tree.push(node);
        }
    }

    // Include any disconnected cyclic components safely
    for idx in 0..entries.len() {
        if !visited.contains(&idx) {
            if let Some(node) = build_tree_node(
                idx,
                entries,
                &children_map,
                labels_by_id,
                label_timestamps_by_id,
                &mut visited,
            ) {
                tree.push(node);
            }
        }
    }

    tree
}

fn parse_session_file(path: &Path, fallback_cwd: &str) -> AppResult<SessionDetailPayload> {
    let meta = std::fs::metadata(path)?;
    if !meta.is_file() {
        return Err(AppError::InvalidPath(format!(
            "Session path is not a file: {}",
            path.display()
        )));
    }
    let size_bytes = meta.len();
    if size_bytes > MAX_SESSION_BYTES {
        return Err(AppError::InvalidPath(format!(
            "Session file exceeds 20 MB limit ({} bytes): {}",
            size_bytes,
            path.display()
        )));
    }

    let bytes = std::fs::read(path)?;
    let mtime_ms = meta
        .modified()
        .map(system_time_to_epoch_ms)
        .unwrap_or(0);
    let mtime_iso = epoch_ms_to_iso8601(mtime_ms);

    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let default_id = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| file_name.clone());

    let mut header_id: Option<String> = None;
    let mut header_version: u32 = 1;
    let mut header_timestamp: Option<String> = None;
    let mut header_cwd: Option<String> = None;
    let mut parent_session: Option<String> = None;

    let mut entries: Vec<Value> = Vec::new();
    let mut skipped_lines: usize = 0;

    let mut name: Option<String> = None;
    let mut first_user_message: Option<String> = None;
    let mut last_message_preview: Option<String> = None;
    let mut search_text = String::new();
    let mut latest_parsed_ts: Option<i64> = None;

    let mut message_count: usize = 0;
    let mut user_message_count: usize = 0;
    let mut assistant_message_count: usize = 0;
    let mut tool_call_count: usize = 0;
    let mut model: Option<String> = None;
    let mut provider: Option<String> = None;
    let mut total_tokens: u64 = 0;
    let mut total_cost: f64 = 0.0;

    let mut labels_by_id: HashMap<String, String> = HashMap::new();
    let mut label_timestamps_by_id: HashMap<String, String> = HashMap::new();
    let mut prev_entry_id: Option<String> = None;

    // Strictly split on LF (0x0A) so U+2028/U+2029 inside JSON strings stay intact
    for raw_slice in bytes.split(|&b| b == b'\n') {
        let trimmed_slice = if raw_slice.last() == Some(&b'\r') {
            &raw_slice[..raw_slice.len() - 1]
        } else {
            raw_slice
        };
        let line_str = String::from_utf8_lossy(trimmed_slice);
        let line = line_str.trim();
        if line.is_empty() {
            continue;
        }

        let Ok(mut val) = serde_json::from_str::<Value>(line) else {
            skipped_lines += 1;
            continue;
        };

        let Some(obj) = val.as_object_mut() else {
            skipped_lines += 1;
            continue;
        };

        let entry_type = obj
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();

        if entry_type == "session" && header_id.is_none() {
            header_id = obj
                .get("id")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .or_else(|| Some(default_id.clone()));
            header_version = obj
                .get("version")
                .and_then(Value::as_u64)
                .and_then(|v| u32::try_from(v).ok())
                .unwrap_or(1);
            header_timestamp = obj
                .get("timestamp")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            if let Some(ts_str) = header_timestamp.as_deref() {
                if let Some(ms) = parse_iso8601_to_epoch_ms(ts_str) {
                    latest_parsed_ts = Some(latest_parsed_ts.map_or(ms, |prev| prev.max(ms)));
                }
            }
            header_cwd = obj
                .get("cwd")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            parent_session = obj
                .get("parentSession")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            continue;
        }

        // Normalize legacy v1 entries lacking id / parentId
        let entry_idx = entries.len();
        let had_id = obj
            .get("id")
            .and_then(Value::as_str)
            .is_some_and(|s| !s.is_empty());
        let entry_id = if had_id {
            obj.get("id")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string()
        } else {
            let synthetic = format!("v1-entry-{}", entry_idx);
            obj.insert("id".to_string(), Value::String(synthetic.clone()));
            synthetic
        };

        if !obj.contains_key("parentId") {
            let parent_val = if !had_id || header_version < 2 {
                prev_entry_id
                    .as_ref()
                    .map(|p| Value::String(p.clone()))
                    .unwrap_or(Value::Null)
            } else {
                Value::Null
            };
            obj.insert("parentId".to_string(), parent_val);
        }

        if !obj.get("timestamp").is_some_and(|v| v.is_string()) {
            let fallback_ts = header_timestamp
                .clone()
                .unwrap_or_else(|| mtime_iso.clone());
            obj.insert("timestamp".to_string(), Value::String(fallback_ts));
        }

        if let Some(ts_str) = obj.get("timestamp").and_then(Value::as_str) {
            if let Some(ms) = parse_iso8601_to_epoch_ms(ts_str) {
                latest_parsed_ts = Some(latest_parsed_ts.map_or(ms, |prev| prev.max(ms)));
            }
        }

        prev_entry_id = Some(entry_id.clone());

        match entry_type.as_str() {
            "session_info" => {
                if let Some(raw_name) = obj.get("name").and_then(Value::as_str) {
                    let trimmed = raw_name.trim();
                    if !trimmed.is_empty() {
                        name = Some(trimmed.to_string());
                        append_search_snippet(&mut search_text, trimmed);
                    }
                }
            }
            "label" => {
                if let Some(target_id) = obj.get("targetId").and_then(Value::as_str) {
                    let ts_str = obj
                        .get("timestamp")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string();
                    let label_text = obj
                        .get("label")
                        .and_then(Value::as_str)
                        .map(str::trim)
                        .filter(|s| !s.is_empty());
                    if let Some(lbl) = label_text {
                        labels_by_id.insert(target_id.to_string(), lbl.to_string());
                        if !ts_str.is_empty() {
                            label_timestamps_by_id.insert(target_id.to_string(), ts_str);
                        }
                        append_search_snippet(&mut search_text, lbl);
                    } else {
                        labels_by_id.remove(target_id);
                        label_timestamps_by_id.remove(target_id);
                    }
                }
            }
            "model_change" => {
                if let Some(p) = obj
                    .get("provider")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    provider = Some(p.to_string());
                }
                if let Some(m) = obj
                    .get("modelId")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    model = Some(m.to_string());
                }
            }
            "compaction" | "branch_summary" => {
                if let Some(summary_txt) = obj.get("summary").and_then(Value::as_str) {
                    append_search_snippet(&mut search_text, summary_txt);
                }
            }
            "message" => {
                if let Some(msg) = obj.get("message") {
                    if let Some(msg_ts) = msg.get("timestamp").and_then(Value::as_i64) {
                        latest_parsed_ts =
                            Some(latest_parsed_ts.map_or(msg_ts, |prev| prev.max(msg_ts)));
                    }
                    let role = msg.get("role").and_then(Value::as_str).unwrap_or_default();
                    match role {
                        "user" => {
                            message_count += 1;
                            user_message_count += 1;
                            let txt = extract_message_text(msg);
                            if let Some(preview) = collapse_and_truncate(&txt, MAX_PREVIEW_CHARS) {
                                if first_user_message.is_none() {
                                    first_user_message = Some(preview.clone());
                                }
                                last_message_preview = Some(preview);
                            }
                            append_search_snippet(&mut search_text, &txt);
                        }
                        "assistant" => {
                            message_count += 1;
                            assistant_message_count += 1;
                            if let Some(p) = msg
                                .get("provider")
                                .and_then(Value::as_str)
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                            {
                                provider = Some(p.to_string());
                            }
                            if let Some(m) = msg
                                .get("model")
                                .and_then(Value::as_str)
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                            {
                                model = Some(m.to_string());
                            }
                            if let Some(usage) = msg.get("usage") {
                                if let Some(t) = usage.get("totalTokens").and_then(Value::as_u64) {
                                    total_tokens = total_tokens.saturating_add(t);
                                }
                                if let Some(cost) = usage
                                    .get("cost")
                                    .and_then(|c| c.get("total"))
                                    .and_then(Value::as_f64)
                                {
                                    total_cost += cost;
                                }
                            }
                            if let Some(arr) = msg.get("content").and_then(Value::as_array) {
                                for block in arr {
                                    if block.get("type").and_then(Value::as_str) == Some("toolCall")
                                    {
                                        tool_call_count += 1;
                                    }
                                }
                            }
                            let txt = extract_message_text(msg);
                            if let Some(preview) = collapse_and_truncate(&txt, MAX_PREVIEW_CHARS) {
                                last_message_preview = Some(preview);
                            }
                            append_search_snippet(&mut search_text, &txt);
                        }
                        "bashExecution" => {
                            if let Some(cmd) = msg.get("command").and_then(Value::as_str) {
                                append_search_snippet(&mut search_text, cmd);
                            }
                        }
                        _ => {}
                    }
                }
            }
            _ => {}
        }

        entries.push(val);
    }

    let id = header_id.unwrap_or(default_id);
    let cwd = header_cwd.unwrap_or_else(|| fallback_cwd.to_string());
    let created_at = header_timestamp.unwrap_or(mtime_iso);
    let updated_at = latest_parsed_ts.unwrap_or(mtime_ms);

    // Prepend id, name, cwd, and model to search_text cleanly within cap
    let mut final_search = String::new();
    if let Some(n) = name.as_deref() {
        append_search_snippet(&mut final_search, n);
    }
    append_search_snippet(&mut final_search, &id);
    append_search_snippet(&mut final_search, &cwd);
    if let Some(m) = model.as_deref() {
        append_search_snippet(&mut final_search, m);
    }
    if !search_text.is_empty() {
        append_search_snippet(&mut final_search, &search_text);
    }

    let tree = build_session_tree(&entries, &labels_by_id, &label_timestamps_by_id);
    let entry_count = entries.len();
    let branch_count = if entry_count == 0 {
        0
    } else {
        count_tree_leaves(&tree).max(1)
    };
    let leaf_id = entries
        .last()
        .and_then(|e| e.get("id").and_then(Value::as_str))
        .map(str::to_string);

    let summary = SessionSummary {
        id,
        file_path: path.to_string_lossy().into_owned(),
        file_name,
        cwd,
        name,
        first_user_message,
        last_message_preview,
        search_text: final_search,
        created_at,
        updated_at,
        message_count,
        user_message_count,
        assistant_message_count,
        tool_call_count,
        entry_count,
        branch_count,
        model,
        provider,
        total_tokens,
        total_cost: (total_cost * 10_000.0).round() / 10_000.0,
        size_bytes,
        version: header_version,
    };

    Ok(SessionDetailPayload {
        summary,
        parent_session,
        entries,
        tree,
        leaf_id,
        skipped_lines,
    })
}

fn collect_jsonl_in_dir(dir: &Path, seen: &mut HashSet<PathBuf>, out: &mut Vec<(i64, PathBuf)>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.extension().and_then(|e| e.to_str()).is_none_or(|e| !e.eq_ignore_ascii_case("jsonl")) {
            continue;
        }
        let Ok(meta) = std::fs::metadata(&p) else {
            continue;
        };
        if !meta.is_file() || meta.len() > MAX_SESSION_BYTES {
            continue;
        }
        let canonical = std::fs::canonicalize(&p).unwrap_or_else(|_| p.clone());
        if !seen.insert(canonical) {
            continue;
        }
        let mtime = meta.modified().map(system_time_to_epoch_ms).unwrap_or(0);
        out.push((mtime, p));
    }
}

pub fn list_pi_sessions_in_root(
    sessions_root: &Path,
    cwd: &str,
    scope: Option<&str>,
) -> AppResult<SessionListPayload> {
    let normalized_scope = match scope.map(str::trim) {
        Some("all") => "all".to_string(),
        _ => "cwd".to_string(),
    };
    let sessions_dir_str = sessions_root.to_string_lossy().into_owned();

    if !sessions_root.is_dir() {
        return Ok(SessionListPayload {
            sessions_dir: sessions_dir_str,
            scope: normalized_scope,
            sessions: Vec::new(),
        });
    }

    let mut seen: HashSet<PathBuf> = HashSet::new();
    let mut candidates: Vec<(i64, PathBuf)> = Vec::new();

    if normalized_scope == "cwd" {
        let primary_dir = sessions_root.join(encode_pi_session_dir(cwd));
        collect_jsonl_in_dir(&primary_dir, &mut seen, &mut candidates);

        if let Ok(canon_cwd) = std::fs::canonicalize(cwd.trim()) {
            let canon_str = canon_cwd.to_string_lossy();
            if canon_str.as_ref() != cwd.trim() {
                let alt_dir = sessions_root.join(encode_pi_session_dir(canon_str.as_ref()));
                collect_jsonl_in_dir(&alt_dir, &mut seen, &mut candidates);
            }
        }
    } else {
        // Direct .jsonl files in root (if any) + immediate project subdirectories
        collect_jsonl_in_dir(sessions_root, &mut seen, &mut candidates);
        if let Ok(entries) = std::fs::read_dir(sessions_root) {
            for entry in entries.flatten() {
                let sub = entry.path();
                if sub.is_dir() {
                    collect_jsonl_in_dir(&sub, &mut seen, &mut candidates);
                }
            }
        }
        candidates.sort_by(|a, b| b.0.cmp(&a.0));
        if candidates.len() > MAX_ALL_SCOPE_FILES {
            candidates.truncate(MAX_ALL_SCOPE_FILES);
        }
    }

    let mut sessions: Vec<SessionSummary> = Vec::with_capacity(candidates.len());
    for (_, path) in candidates {
        if let Ok(detail) = parse_session_file(&path, cwd) {
            sessions.push(detail.summary);
        }
    }

    sessions.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));

    Ok(SessionListPayload {
        sessions_dir: sessions_dir_str,
        scope: normalized_scope,
        sessions,
    })
}

pub fn read_pi_session_in_roots(allowed_roots: &[&Path], path: &str) -> AppResult<SessionDetailPayload> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidPath("Session path is empty".to_string()));
    }
    let target = PathBuf::from(trimmed);
    if target
        .extension()
        .and_then(|e| e.to_str())
        .is_none_or(|e| !e.eq_ignore_ascii_case("jsonl"))
    {
        return Err(AppError::InvalidPath(format!(
            "Session file must have .jsonl extension: {}",
            path
        )));
    }
    if !target.is_file() {
        return Err(AppError::InvalidPath(format!(
            "Session file does not exist: {}",
            path
        )));
    }

    let canonical_target = std::fs::canonicalize(&target)?;
    let is_allowed = allowed_roots.iter().any(|root| {
        std::fs::canonicalize(root)
            .map(|canon_root| canonical_target.starts_with(&canon_root))
            .unwrap_or(false)
    });

    if !is_allowed {
        return Err(AppError::InvalidPath(format!(
            "Session file escapes sessions directory: {}",
            path
        )));
    }

    parse_session_file(&canonical_target, "")
}

pub fn list_pi_sessions(cwd: &str, scope: Option<&str>) -> AppResult<SessionListPayload> {
    let root = resolve_sessions_root();
    list_pi_sessions_in_root(&root, cwd, scope)
}

pub fn read_pi_session(path: &str) -> AppResult<SessionDetailPayload> {
    let primary_root = resolve_sessions_root();
    let legacy_root = resolve_legacy_sessions_root();
    let mut roots: Vec<&Path> = vec![primary_root.as_path()];
    if let Some(ref legacy) = legacy_root {
        if legacy != &primary_root {
            roots.push(legacy.as_path());
        }
    }
    read_pi_session_in_roots(&roots, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_sessions_root(tag: &str) -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("luther-sessions-{}-{}", tag, nonce));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn encodes_pi_session_dir_for_unix_and_windows_paths() {
        assert_eq!(
            encode_pi_session_dir("/Users/alice/workspace/pi-desk"),
            "--Users-alice-workspace-pi-desk--"
        );
        assert_eq!(
            encode_pi_session_dir("/Users/alice/workspace/pi-desk/"),
            "--Users-alice-workspace-pi-desk--"
        );
        assert_eq!(
            encode_pi_session_dir("D:\\workspace\\pi"),
            "--D--workspace-pi--"
        );
    }

    #[test]
    fn parses_iso8601_timestamps_with_utc_and_offsets() {
        assert_eq!(
            parse_iso8601_to_epoch_ms("1970-01-01T00:00:00.000Z"),
            Some(0)
        );
        assert_eq!(
            parse_iso8601_to_epoch_ms("2026-06-15T12:30:45.250Z"),
            Some(1_781_526_645_250)
        );
        assert_eq!(
            parse_iso8601_to_epoch_ms("2026-06-15T20:30:45.250+08:00"),
            Some(1_781_526_645_250)
        );
        assert_eq!(parse_iso8601_to_epoch_ms("not-a-timestamp"), None);
    }

    #[test]
    fn lists_and_sorts_sessions_with_cwd_and_all_scopes() {
        let root = temp_sessions_root("list");
        let cwd_a = "/Users/alice/workspace/pi-desk";
        let cwd_b = "/Users/alice/workspace/other-repo";
        let dir_a = root.join(encode_pi_session_dir(cwd_a));
        let dir_b = root.join(encode_pi_session_dir(cwd_b));
        std::fs::create_dir_all(&dir_a).unwrap();
        std::fs::create_dir_all(&dir_b).unwrap();

        let s1 = concat!(
            "{\"type\":\"session\",\"version\":3,\"id\":\"s1\",\"timestamp\":\"2026-06-01T10:00:00.000Z\",\"cwd\":\"/Users/alice/workspace/pi-desk\"}\n",
            "{\"type\":\"message\",\"id\":\"e1\",\"parentId\":null,\"timestamp\":\"2026-06-01T10:00:01.000Z\",\"message\":{\"role\":\"user\",\"content\":\"Older prompt\",\"timestamp\":1780308001000}}\n"
        );
        let s2 = concat!(
            "{\"type\":\"session\",\"version\":3,\"id\":\"s2\",\"timestamp\":\"2026-06-02T10:00:00.000Z\",\"cwd\":\"/Users/alice/workspace/pi-desk\"}\n",
            "{\"type\":\"session_info\",\"id\":\"e0\",\"parentId\":null,\"timestamp\":\"2026-06-02T10:00:00.500Z\",\"name\":\"Newer Session\"}\n",
            "{\"type\":\"message\",\"id\":\"e1\",\"parentId\":\"e0\",\"timestamp\":\"2026-06-02T10:00:02.000Z\",\"message\":{\"role\":\"user\",\"content\":\"Newer prompt\",\"timestamp\":1780394402000}}\n"
        );
        let s3 = concat!(
            "{\"type\":\"session\",\"version\":3,\"id\":\"s3\",\"timestamp\":\"2026-06-03T10:00:00.000Z\",\"cwd\":\"/Users/alice/workspace/other-repo\"}\n",
            "{\"type\":\"message\",\"id\":\"e1\",\"parentId\":null,\"timestamp\":\"2026-06-03T10:00:01.000Z\",\"message\":{\"role\":\"user\",\"content\":\"Other repo prompt\",\"timestamp\":1780480801000}}\n"
        );

        std::fs::write(dir_a.join("s1.jsonl"), s1).unwrap();
        std::fs::write(dir_a.join("s2.jsonl"), s2).unwrap();
        std::fs::write(dir_b.join("s3.jsonl"), s3).unwrap();

        let cwd_res = list_pi_sessions_in_root(&root, cwd_a, Some("cwd")).unwrap();
        assert_eq!(cwd_res.scope, "cwd");
        assert_eq!(cwd_res.sessions.len(), 2);
        assert_eq!(cwd_res.sessions[0].id, "s2");
        assert_eq!(cwd_res.sessions[0].name.as_deref(), Some("Newer Session"));
        assert_eq!(cwd_res.sessions[1].id, "s1");

        let all_res = list_pi_sessions_in_root(&root, cwd_a, Some("all")).unwrap();
        assert_eq!(all_res.scope, "all");
        assert_eq!(all_res.sessions.len(), 3);
        assert_eq!(all_res.sessions[0].id, "s3");

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn reads_branched_v3_session_with_labels_and_unicode_separators() {
        let root = temp_sessions_root("branched");
        let dir = root.join(encode_pi_session_dir("/Users/alice/repo"));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("branch-session.jsonl");

        // Include raw U+2028 inside JSON string to verify strict LF splitting
        let content = concat!(
            "{\"type\":\"session\",\"version\":3,\"id\":\"sess-br\",\"timestamp\":\"2026-06-10T09:00:00.000Z\",\"cwd\":\"/Users/alice/repo\",\"parentSession\":\"parent.jsonl\"}\n",
            "{\"type\":\"model_change\",\"id\":\"m1\",\"parentId\":null,\"timestamp\":\"2026-06-10T09:00:01.000Z\",\"provider\":\"anthropic\",\"modelId\":\"claude-sonnet-4\"}\n",
            "{\"type\":\"message\",\"id\":\"u1\",\"parentId\":\"m1\",\"timestamp\":\"2026-06-10T09:00:02.000Z\",\"message\":{\"role\":\"user\",\"content\":\"Line one\u{2028}Line two\",\"timestamp\":1781082002000}}\n",
            "{\"type\":\"message\",\"id\":\"a1\",\"parentId\":\"u1\",\"timestamp\":\"2026-06-10T09:00:05.000Z\",\"message\":{\"role\":\"assistant\",\"content\":[{\"type\":\"text\",\"text\":\"Alt answer\"},{\"type\":\"toolCall\",\"id\":\"tc1\",\"name\":\"read\",\"arguments\":{\"path\":\"Cargo.toml\"}}],\"usage\":{\"totalTokens\":1200,\"cost\":{\"total\":0.012}},\"timestamp\":1781082005000}}\n",
            "{\"type\":\"message\",\"id\":\"a2\",\"parentId\":\"u1\",\"timestamp\":\"2026-06-10T09:00:09.000Z\",\"message\":{\"role\":\"assistant\",\"content\":[{\"type\":\"text\",\"text\":\"Main answer\"}],\"usage\":{\"totalTokens\":800,\"cost\":{\"total\":0.008}},\"timestamp\":1781082009000}}\n",
            "{\"type\":\"label\",\"id\":\"lbl1\",\"parentId\":\"a2\",\"timestamp\":\"2026-06-10T09:00:10.000Z\",\"targetId\":\"a1\",\"label\":\"CHECKPOINT\"}\n"
        );
        std::fs::write(&file, content).unwrap();

        let detail = read_pi_session_in_roots(&[root.as_path()], file.to_str().unwrap()).unwrap();
        assert_eq!(detail.summary.id, "sess-br");
        assert_eq!(detail.parent_session.as_deref(), Some("parent.jsonl"));
        assert_eq!(detail.summary.branch_count, 2);
        assert_eq!(detail.summary.tool_call_count, 1);
        assert_eq!(detail.summary.total_tokens, 2000);
        assert_eq!(detail.summary.model.as_deref(), Some("claude-sonnet-4"));
        assert_eq!(detail.leaf_id.as_deref(), Some("lbl1"));
        assert_eq!(detail.skipped_lines, 0);

        let root_node = &detail.tree[0];
        let u1 = &root_node.children[0];
        assert_eq!(u1.children.len(), 2);
        assert_eq!(u1.children[0].label.as_deref(), Some("CHECKPOINT"));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn reads_legacy_v1_linear_session_and_skips_malformed_lines() {
        let root = temp_sessions_root("v1");
        let dir = root.join(encode_pi_session_dir("/Users/alice/v1"));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("legacy.jsonl");

        let content = concat!(
            "{\"type\":\"session\",\"id\":\"legacy-1\",\"timestamp\":\"2026-01-05T08:00:00.000Z\",\"cwd\":\"/Users/alice/v1\"}\n",
            "{not valid json}\n",
            "{\"type\":\"message\",\"timestamp\":\"2026-01-05T08:00:01.000Z\",\"message\":{\"role\":\"user\",\"content\":\"Hello v1\",\"timestamp\":1767600001000}}\n",
            "{\"type\":\"message\",\"timestamp\":\"2026-01-05T08:00:03.000Z\",\"message\":{\"role\":\"assistant\",\"content\":[{\"type\":\"text\",\"text\":\"Reply v1\"}],\"timestamp\":1767600003000}}\n"
        );
        std::fs::write(&file, content).unwrap();

        let detail = read_pi_session_in_roots(&[root.as_path()], file.to_str().unwrap()).unwrap();
        assert_eq!(detail.summary.version, 1);
        assert_eq!(detail.skipped_lines, 1);
        assert_eq!(detail.entries.len(), 2);
        assert_eq!(detail.tree.len(), 1);
        assert_eq!(detail.tree[0].children.len(), 1);
        assert_eq!(detail.summary.branch_count, 1);
        assert_eq!(detail.summary.first_user_message.as_deref(), Some("Hello v1"));
        assert_eq!(detail.summary.last_message_preview.as_deref(), Some("Reply v1"));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_non_jsonl_and_outside_root_paths() {
        let root = temp_sessions_root("sec-root");
        let outside = temp_sessions_root("sec-outside");
        let bad_ext = root.join("notes.txt");
        let escaped = outside.join("secret.jsonl");
        std::fs::write(&bad_ext, "hi").unwrap();
        std::fs::write(&escaped, "{}").unwrap();

        assert!(read_pi_session_in_roots(&[root.as_path()], bad_ext.to_str().unwrap()).is_err());
        assert!(read_pi_session_in_roots(&[root.as_path()], escaped.to_str().unwrap()).is_err());

        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::remove_dir_all(&outside);
    }
}

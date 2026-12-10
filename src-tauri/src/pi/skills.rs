use crate::pi::path::expand_tilde;
use serde::Serialize;
use std::path::Path;

pub const DEFAULT_SKILLS_DIR: &str = "~/.agents/skills";
pub const SKILLS_DIR_KEY: &str = "luther_skills_dir";
pub const SELECTED_SKILLS_KEY: &str = "luther_selected_skills";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillEntry {
    pub id: String,
    pub name: String,
    pub description: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillsListPayload {
    pub skills_dir: String,
    pub resolved_dir: String,
    pub skills: Vec<SkillEntry>,
}

fn unquote_yaml(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.len() >= 2
        && ((trimmed.starts_with('"') && trimmed.ends_with('"'))
            || (trimmed.starts_with('\'') && trimmed.ends_with('\'')))
    {
        return trimmed[1..trimmed.len() - 1].to_string();
    }
    trimmed.to_string()
}

/// Parses `name` and `description` from a SKILL.md YAML frontmatter block (`--- ... ---`).
fn parse_frontmatter(content: &str) -> (Option<String>, Option<String>) {
    let normalized = content.replace("\r\n", "\n");
    let mut lines = normalized.lines();
    let Some(first) = lines.next() else {
        return (None, None);
    };
    if first.trim() != "---" {
        return (None, None);
    }

    let mut name: Option<String> = None;
    let mut description_parts: Vec<String> = Vec::new();
    let mut in_description = false;

    for line in lines {
        if line.trim() == "---" {
            break;
        }

        if in_description {
            if line.starts_with(' ') || line.starts_with('\t') {
                let piece = line.trim();
                if !piece.is_empty() {
                    description_parts.push(piece.to_string());
                }
                continue;
            }
            in_description = false;
        }

        if let Some(rest) = line.strip_prefix("name:") {
            let val = unquote_yaml(rest);
            if !val.is_empty() {
                name = Some(val);
            }
        } else if let Some(rest) = line.strip_prefix("description:") {
            let trimmed = rest.trim();
            if trimmed == ">" || trimmed == "|" || trimmed == ">-" || trimmed == "|-" || trimmed.is_empty() {
                in_description = true;
            } else {
                let val = unquote_yaml(trimmed);
                if !val.is_empty() {
                    description_parts.push(val);
                }
                in_description = true;
            }
        }
    }

    let description = if description_parts.is_empty() {
        None
    } else {
        Some(description_parts.join(" "))
    };

    (name, description)
}

fn find_skill_md(dir: &Path) -> Option<std::path::PathBuf> {
    let upper = dir.join("SKILL.md");
    if upper.is_file() {
        return Some(upper);
    }
    let lower = dir.join("skill.md");
    if lower.is_file() {
        return Some(lower);
    }
    None
}

/// Discovers all skill folders (containing `SKILL.md`) or standalone `.md` skills in `skills_dir`.
pub fn discover_skills(skills_dir: &str) -> SkillsListPayload {
    let display_dir = if skills_dir.trim().is_empty() {
        DEFAULT_SKILLS_DIR.to_string()
    } else {
        skills_dir.trim().to_string()
    };
    let resolved_path = expand_tilde(&display_dir);
    let resolved_dir = resolved_path.to_string_lossy().into_owned();

    let mut skills: Vec<SkillEntry> = Vec::new();

    if let Ok(entries) = std::fs::read_dir(&resolved_path) {
        for entry in entries.flatten() {
            let entry_path = entry.path();
            let file_name = entry.file_name().to_string_lossy().into_owned();
            if file_name.starts_with('.') {
                continue;
            }

            // Follow symlinks via std::fs::metadata
            let Ok(meta) = std::fs::metadata(&entry_path) else {
                continue;
            };

            if meta.is_dir() {
                if let Some(md_path) = find_skill_md(&entry_path) {
                    let content = std::fs::read_to_string(&md_path).unwrap_or_default();
                    let (parsed_name, parsed_desc) = parse_frontmatter(&content);
                    skills.push(SkillEntry {
                        id: file_name.clone(),
                        name: parsed_name.unwrap_or(file_name),
                        description: parsed_desc.unwrap_or_default(),
                        path: entry_path.to_string_lossy().into_owned(),
                    });
                }
            } else if meta.is_file()
                && entry_path
                    .extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("md"))
            {
                let stem = entry_path
                    .file_stem()
                    .map(|s| s.to_string_lossy().into_owned())
                    .unwrap_or_else(|| file_name.clone());
                let content = std::fs::read_to_string(&entry_path).unwrap_or_default();
                let (parsed_name, parsed_desc) = parse_frontmatter(&content);
                skills.push(SkillEntry {
                    id: stem.clone(),
                    name: parsed_name.unwrap_or(stem),
                    description: parsed_desc.unwrap_or_default(),
                    path: entry_path.to_string_lossy().into_owned(),
                });
            }
        }
    }

    skills.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));

    SkillsListPayload {
        skills_dir: display_dir,
        resolved_dir,
        skills,
    }
}

use serde_json::Value;
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager, State};

use super::{
    runtime::AgentRuntimeState,
    support::{canonical_project, safe_filename, validate_segment},
    types::{
        AgentHistoryMessage, AgentProjectRequest, AgentSessionHistory, AgentSessionRequest,
        AgentSessionSummary,
    },
    workspace::{chaojizhiti_dir, ensure_project_workspace, validate_managed_target},
};

pub(super) fn session_directory(workspace: &Path) -> PathBuf {
    chaojizhiti_dir(workspace).join("state/sessions")
}

pub(super) fn session_backup_directory(workspace: &Path) -> PathBuf {
    chaojizhiti_dir(workspace).join("state/session-backup")
}

fn session_jsonl_entries(workspace: &Path, directory: &Path) -> Result<Vec<PathBuf>, String> {
    validate_managed_target(workspace, directory, false)?;
    let mut entries = Vec::new();
    for entry in
        fs::read_dir(directory).map_err(|error| format!("读取超级智体会话目录失败：{error}"))?
    {
        let path = entry
            .map_err(|error| format!("读取超级智体会话条目失败：{error}"))?
            .path();
        validate_managed_target(workspace, &path, false)?;
        let metadata = fs::symlink_metadata(&path)
            .map_err(|error| format!("读取超级智体会话条目失败：{error}"))?;
        if metadata.is_file() && path.extension().and_then(|value| value.to_str()) == Some("jsonl")
        {
            entries.push(path);
        }
    }
    Ok(entries)
}

pub(super) fn protect_project_sessions(workspace: &Path) -> Result<(), String> {
    let sessions = session_directory(workspace);
    let backup = session_backup_directory(workspace);
    validate_managed_target(workspace, &sessions, true)?;
    validate_managed_target(workspace, &backup, true)?;
    fs::create_dir_all(&sessions).map_err(|error| format!("创建超级智体会话目录失败：{error}"))?;
    fs::create_dir_all(&backup)
        .map_err(|error| format!("创建超级智体会话保护目录失败：{error}"))?;
    validate_managed_target(workspace, &sessions, false)?;
    validate_managed_target(workspace, &backup, false)?;

    for source in session_jsonl_entries(workspace, &backup)? {
        let target = sessions.join(source.file_name().unwrap_or_default());
        validate_managed_target(workspace, &target, true)?;
        match fs::symlink_metadata(&target) {
            Ok(metadata) if metadata.is_file() => {}
            Ok(_) => return Err("超级智体会话文件必须是普通文件。".into()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                fs::copy(&source, &target)
                    .map_err(|error| format!("恢复超级智体历史会话失败：{error}"))?;
                validate_managed_target(workspace, &target, false)?;
            }
            Err(error) => return Err(format!("读取超级智体会话文件失败：{error}")),
        }
    }
    for source in session_jsonl_entries(workspace, &sessions)? {
        let target = backup.join(source.file_name().unwrap_or_default());
        validate_managed_target(workspace, &target, true)?;
        fs::copy(&source, &target).map_err(|error| format!("保护超级智体历史会话失败：{error}"))?;
        validate_managed_target(workspace, &target, false)?;
    }
    Ok(())
}

fn remove_session_file(workspace: &Path, path: &Path, label: &str) -> Result<(), String> {
    validate_managed_target(workspace, path, true)?;
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_file() => {
            fs::remove_file(path).map_err(|error| format!("删除{label}失败：{error}"))?;
            validate_managed_target(workspace, path, true)?;
        }
        Ok(_) => return Err(format!("{label}必须是文件。")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(format!("读取{label}失败：{error}")),
    }
    Ok(())
}

pub(super) fn remove_session(workspace: &Path, id: &str) -> Result<(), String> {
    let id = validate_segment(id, "会话")?;
    let file_name = format!("{id}.jsonl");
    let current = session_directory(workspace).join(&file_name);
    let backup = session_backup_directory(workspace).join(file_name);
    remove_session_file(workspace, &current, "超级智体会话文件")?;
    remove_session_file(workspace, &backup, "超级智体会话保护副本")
}

fn session_files(workspace: &Path) -> Result<Vec<PathBuf>, String> {
    let mut by_name = BTreeMap::<String, PathBuf>::new();
    for directory in [
        session_backup_directory(workspace),
        session_directory(workspace),
    ] {
        if !directory.exists() {
            continue;
        }
        for path in session_jsonl_entries(workspace, &directory)? {
            if let Some(name) = path.file_name().and_then(|value| value.to_str()) {
                by_name.insert(name.to_string(), path);
            }
        }
    }
    Ok(by_name.into_values().collect())
}

fn read_jsonl_values(path: &Path) -> Result<Vec<Value>, String> {
    let text =
        fs::read_to_string(path).map_err(|error| format!("读取超级智体历史会话失败：{error}"))?;
    let mut values = Vec::new();
    for (index, line) in text.lines().enumerate() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let value = serde_json::from_str::<Value>(trimmed)
            .map_err(|error| format!("解析超级智体历史会话第 {} 行失败：{error}", index + 1))?;
        values.push(value);
    }
    Ok(values)
}

fn content_text(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Array(items) => {
            let mut parts = Vec::new();
            for item in items {
                let Some(object) = item.as_object() else {
                    return serde_json::to_string_pretty(value).unwrap_or_default();
                };
                match object.get("type").and_then(Value::as_str) {
                    Some("text") => {
                        if let Some(text) = object.get("text").and_then(Value::as_str) {
                            parts.push(text.to_string());
                        }
                    }
                    Some("tool_result") => {
                        if let Some(text) = object.get("content").and_then(Value::as_str) {
                            parts.push(text.to_string());
                        } else if let Some(content) = object.get("content") {
                            parts.push(serde_json::to_string_pretty(content).unwrap_or_default());
                        }
                    }
                    Some("tool_use") => {
                        let name = object.get("name").and_then(Value::as_str).unwrap_or("tool");
                        let input = object.get("input").cloned().unwrap_or(Value::Null);
                        let input_text = serde_json::to_string_pretty(&input).unwrap_or_default();
                        parts.push(format!("调用工具：{name}\n{input_text}"));
                    }
                    _ => return serde_json::to_string_pretty(value).unwrap_or_default(),
                }
            }
            parts.join("\n")
        }
        _ => serde_json::to_string_pretty(value).unwrap_or_default(),
    }
}

fn compact_title(text: &str) -> String {
    let compact = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut title = String::new();
    for character in compact.chars().take(60) {
        title.push(character);
    }
    title
}

fn history_message_from_entry(entry: &Value) -> Option<AgentHistoryMessage> {
    let entry_type = entry.get("type").and_then(Value::as_str)?;
    let content = entry.get("content").unwrap_or(&Value::Null);
    match entry_type {
        "user" => {
            let is_tool_result = content.as_array().is_some_and(|items| {
                !items.is_empty()
                    && items
                        .iter()
                        .all(|item| item.get("type").and_then(Value::as_str) == Some("tool_result"))
            });
            Some(AgentHistoryMessage {
                role: if is_tool_result {
                    "tool".into()
                } else {
                    "user".into()
                },
                content: content_text(content),
                tool_name: None,
                tool_done: is_tool_result.then_some(true),
                tool_input: None,
            })
        }
        "assistant" => {
            let tool_use = content.as_array().and_then(|items| {
                items
                    .iter()
                    .find(|item| item.get("type").and_then(Value::as_str) == Some("tool_use"))
            });
            Some(AgentHistoryMessage {
                role: "assistant".into(),
                content: content_text(content),
                tool_name: tool_use
                    .and_then(|item| item.get("name").and_then(Value::as_str))
                    .map(str::to_string),
                tool_done: None,
                tool_input: tool_use.and_then(|item| item.get("input")).cloned(),
            })
        }
        _ => None,
    }
}

fn summarize_session_file(path: &Path) -> Result<AgentSessionSummary, String> {
    let values = read_jsonl_values(path)?;
    let id = values
        .iter()
        .find(|value| value.get("type").and_then(Value::as_str) == Some("header"))
        .and_then(|value| value.get("id").and_then(Value::as_str))
        .or_else(|| path.file_stem().and_then(|value| value.to_str()))
        .ok_or_else(|| "超级智体会话缺少 ID。".to_string())?;
    let id = validate_segment(id, "会话")?;
    let model = values
        .iter()
        .rev()
        .find_map(|value| value.get("model").and_then(Value::as_str))
        .unwrap_or("")
        .strip_prefix("oai/")
        .unwrap_or_else(|| {
            values
                .iter()
                .rev()
                .find_map(|value| value.get("model").and_then(Value::as_str))
                .unwrap_or("")
        })
        .to_string();
    let messages = values
        .iter()
        .filter(|value| history_message_from_entry(value).is_some())
        .count();
    let title = values
        .iter()
        .filter_map(history_message_from_entry)
        .find(|message| message.role == "user" && !message.content.trim().is_empty())
        .map(|message| compact_title(&message.content))
        .filter(|title| !title.is_empty());
    Ok(AgentSessionSummary {
        id,
        model,
        messages,
        title,
    })
}

fn session_path(workspace: &Path, id: &str) -> Result<PathBuf, String> {
    let id = validate_segment(id, "会话")?;
    let file_name = safe_filename(&format!("{id}.jsonl"));
    if file_name != format!("{id}.jsonl") {
        return Err("会话 ID 无效。".into());
    }
    for directory in [
        session_directory(workspace),
        session_backup_directory(workspace),
    ] {
        let candidate = directory.join(&file_name);
        if candidate.exists() {
            validate_managed_target(workspace, &candidate, false)?;
            return Ok(candidate);
        }
    }
    Err(format!("超级智体会话不存在：{id}"))
}

pub async fn sessions_list(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentProjectRequest,
) -> Result<Vec<AgentSessionSummary>, String> {
    let project = canonical_project(&request.project_path)?;
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位项目状态目录：{error}"))?;
    let workspace = ensure_project_workspace(&app_data, &project)?.path;
    let mut sessions = Vec::new();
    for path in session_files(&workspace)? {
        if let Ok(summary) = summarize_session_file(&path) {
            sessions.push(summary);
        }
    }
    sessions.sort_by(|left, right| right.id.cmp(&left.id));
    Ok(sessions)
}

pub async fn session_read(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentSessionRequest,
) -> Result<AgentSessionHistory, String> {
    let project = canonical_project(&request.project_path)?;
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位项目状态目录：{error}"))?;
    let workspace = ensure_project_workspace(&app_data, &project)?.path;
    let path = session_path(&workspace, &request.id)?;
    let messages = read_jsonl_values(&path)?
        .into_iter()
        .filter_map(|value| history_message_from_entry(&value))
        .collect();
    Ok(AgentSessionHistory {
        id: request.id,
        messages,
    })
}

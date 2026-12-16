use serde_json::Value;
use std::{collections::BTreeSet, path::Path};

use super::{
    skills::builtin_skill_names,
    support::{checked_metadata, validate_segment},
};

pub(super) fn validate_turn_resources(
    message: &Value,
    global_kms_root: Option<&Path>,
    allowed_skill_names: Option<&BTreeSet<String>>,
) -> Result<(), String> {
    let Some(resources) = message.get("turnResources") else {
        return Ok(());
    };
    if message.get("type").and_then(Value::as_str) != Some("shell_input") {
        return Err("单轮资源只能随对话消息发送。".into());
    }
    let object = resources
        .as_object()
        .ok_or_else(|| "单轮资源必须是 JSON 对象。".to_string())?;
    if object
        .keys()
        .any(|key| !matches!(key.as_str(), "schema" | "skills" | "knowledgeBases"))
    {
        return Err("单轮资源包含不支持的字段。".into());
    }
    if object.get("schema").and_then(Value::as_str) != Some("chaojizhiti.turn-resources/v1") {
        return Err("单轮资源协议版本无效。".into());
    }

    let read_names = |field: &str| -> Result<Vec<String>, String> {
        let values = object
            .get(field)
            .and_then(Value::as_array)
            .ok_or_else(|| format!("单轮资源字段 {field} 必须是字符串数组。"))?;
        if values.len() > 8 {
            return Err(format!("单轮资源字段 {field} 最多允许 8 项。"));
        }
        let mut names = Vec::with_capacity(values.len());
        let mut unique = BTreeSet::new();
        for value in values {
            let raw = value
                .as_str()
                .ok_or_else(|| format!("单轮资源字段 {field} 必须是字符串数组。"))?;
            let name = validate_segment(raw, "单轮资源")?;
            if name.starts_with('.') || name.contains("..") {
                return Err(format!("单轮资源 {name} 名称无效。"));
            }
            if !unique.insert(name.clone()) {
                return Err(format!("单轮资源 {name} 不能重复选择。"));
            }
            names.push(name);
        }
        Ok(names)
    };

    let skills = read_names("skills")?;
    let knowledge_bases = read_names("knowledgeBases")?;
    let builtin_names;
    let allowed = match allowed_skill_names {
        Some(names) => names,
        None => {
            builtin_names = builtin_skill_names();
            &builtin_names
        }
    };
    for name in &skills {
        if !allowed.contains(name) {
            return Err(format!("Skill {name} 未启用或不可用。"));
        }
    }
    if skills.is_empty() && knowledge_bases.is_empty() {
        return Err("单轮资源至少需要选择一个 Skill 或知识库。".into());
    }

    let text = message
        .get("text")
        .and_then(Value::as_str)
        .ok_or_else(|| "带单轮资源的对话消息必须包含文本。".to_string())?
        .trim();
    if text.starts_with('/') || text.starts_with('!') {
        return Err("单轮资源不能与斜杠命令或 Shell 命令同时使用。".into());
    }

    if !knowledge_bases.is_empty() {
        let root = global_kms_root.ok_or_else(|| "全局知识库目录不可用。".to_string())?;
        let root_metadata = checked_metadata(root, "全局知识库目录")?
            .ok_or_else(|| "全局知识库目录不存在。".to_string())?;
        if !root_metadata.is_dir() {
            return Err("全局知识库路径必须是目录。".into());
        }
        let canonical_root = std::fs::canonicalize(root)
            .map_err(|error| format!("规范化全局知识库目录失败：{error}"))?;
        for name in knowledge_bases {
            let candidate = root.join(&name);
            let metadata = checked_metadata(&candidate, "所选知识库")?
                .ok_or_else(|| format!("所选知识库不存在：{name}"))?;
            if !metadata.is_dir() {
                return Err(format!("所选知识库不是安全目录：{name}"));
            }
            let canonical = std::fs::canonicalize(&candidate)
                .map_err(|error| format!("所选知识库不可用（{name}）：{error}"))?;
            if canonical == canonical_root || !canonical.starts_with(&canonical_root) {
                return Err(format!("所选知识库超出全局知识库目录：{name}"));
            }
        }
    }
    Ok(())
}

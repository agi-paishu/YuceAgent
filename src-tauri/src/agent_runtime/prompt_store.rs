use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    fs,
    path::{Path, PathBuf},
};

use super::{
    support::{read_json, read_text_file, user_visible_path, write_json, write_text_file},
    types::{AgentPromptInfo, AgentPromptVariablesInfo},
    workspace::{
        chaojizhiti_dir, validate_managed_target, CHAOJIZHITI_WORKSPACE_DIR, LEGACY_WORKSPACE_DIR,
    },
};

pub(super) const DEFAULT_ASSISTANT_NAME: &str = "超级智体";
pub(super) const DEFAULT_USER_NAME: &str = "智体用户";
const PROJECT_NAMING_TEMPLATE: &str = "\n\n# 项目称呼\n- 你在当前项目中的名称是：{{assistant_name}}。\n- 始终将用户称呼为：{{user_name}}。\n";

// 这些指纹对应历史上写入管理目录的官方默认模板。
// 只迁移逐字节完全一致的旧内置模板，用户自行修改过的内容不会被覆盖。
pub(super) const LEGACY_BUILTIN_PROMPT_HASHES: &[(&str, &str)] = &[
    (
        "agent_team",
        "ce967197909461a00ab6d2b0ebf58c40a4fb41430cf4b23d628313e5968c04cd",
    ),
    (
        "compaction",
        "4a124e099d944c4d7f5965bb6175d95b8d0d6e518ef243c0a5bf0ae6c57eb687",
    ),
    (
        "compaction_system",
        "5a0bb12ebd102eaad923597e7994b0512d85b38860dc7568b67764d4eee9cc1d",
    ),
    (
        "content-extractor",
        "d066930cce3dee7ffc727944d3555d1f594f49a73751aed0404d6fc79329e7b0",
    ),
    (
        "dream",
        "1fd7005eac8af1d27f43b7252607459f13ca24ca7f58cee8f99a890728eaa136",
    ),
    (
        "kms-linker",
        "720167bcb718a598a995f4ee4eb55fa0a47642f9aa1881bc202435b22a961483",
    ),
    (
        "kms-maintain",
        "124513c8c0b18d4fef6eb770a4c7e1be3dec7566e1d782f8520824bf4f2c62b1",
    ),
    (
        "kms-reconcile",
        "efa66f447d1fa4a12166dca00580b50ba4082e68c1f7e5be702ab9fad09397df",
    ),
    (
        "lead",
        "73d353ed1abbc7cdb23833e415be7053e339f2ea4cb5f698a9ccd905a3956a31",
    ),
    (
        "subagent",
        "ce2f2e1bfd1da40c8c92e18d1cbc956673cb44bf68f78e037c547020109ee06c",
    ),
    (
        "summarizer",
        "bc423e355942f3b2ed122317f7a0dc93ce72476c71ce9cec0401a4229395f82c",
    ),
    (
        "system",
        "e7cd89f6d3124373dc8c4e21a8ddd931a2f19596fa5e324a6509ba193ef9986b",
    ),
    (
        "translator",
        "9d6f658eb8e003c98eab82feb84e1e3d681de24b78a2e1b4b94543ac82f155bb",
    ),
    (
        "workflow_author",
        "327114d5c99b80a725d1e9031256ce3b4bf256e05715bbe17a33f5e9890a05ca",
    ),
    (
        "worktree",
        "75522637cf1a3809ddb23ae2b384f0eae686560019a467182e60b047b31752d9",
    ),
    (
        "workflow_author",
        "c14e741db345975cf2c1a81c4135c018a5a37a99e1c5fe9afca2bea33db1a082",
    ),
    (
        "kms-linker",
        "be2c3e6423597988881e96b017739a08d9b8c52672c4dee07598825147f1090d",
    ),
    (
        "kms-reconcile",
        "d8249191d22d645ec34a3f9da35c43d8ef6cc5a9848c748750d88bf0a3f0d6cc",
    ),
    // 下列指纹是移除真实代码项目隐藏运行目录指示之前的官方中文默认值。
    (
        "system",
        "2b094b9acc0d720b980d0671a5c3cf2fdb0f246875904761d4a404c97cf12e57",
    ),
    (
        "agent_team",
        "ca04d799ea5d68803096b02a67dc3ecef96ede0231dd0399c58196dc83e09d5d",
    ),
    (
        "dream",
        "9407b030953360fa8100410fc9ab82327d3d3457aa8917dcf4268f88fc1e6c45",
    ),
    (
        "kms-maintain",
        "8e00b05987acd6bcc3c05875b2a6de1e6fd6df97326ef6b4071b2671830555fc",
    ),
    // 历史版本可能只保留已使用默认称呼编译的运行文件，同样只在精确匹配时迁移。
    (
        "system",
        "d63d4f231eb1d81d95ab56f2737f4f043fc70a4503e01f11615a2584fefb0b5a",
    ),
    (
        "agent_team",
        "c3546a3399918eb2de0b2e13606337976b8eb98b816ec93a0d42472881f9195e",
    ),
    (
        "dream",
        "e78452bc010a8ffc324cbbcfae46f8b6d01e5e20ebfa64dc7881ea221ae9c0be",
    ),
    (
        "kms-maintain",
        "7492d2f8206371f00cfacd05d19b19c97c2e6c185969e42359d3e5514821649c",
    ),
];

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum PromptStorage {
    Prompt,
    Agent,
}

pub(super) struct PromptDefinition {
    pub(super) name: &'static str,
    pub(super) label: &'static str,
    pub(super) description: &'static str,
    pub(super) category: &'static str,
    pub(super) storage: PromptStorage,
    pub(super) default_content: &'static str,
}

pub(super) const PROMPT_DEFINITIONS: &[PromptDefinition] = &[
    PromptDefinition {
        name: "system",
        label: "主系统提示词",
        description: "主 Agent 的基础行为、编码规范和工具使用原则。",
        category: "运行模板",
        storage: PromptStorage::Prompt,
        default_content: include_str!("../../resources/chaojizhiti/v0.97.0/system.md"),
    },
    PromptDefinition {
        name: "lead",
        label: "团队负责人",
        description: "Agent Team 中负责人协调成员时追加的提示词。",
        category: "运行模板",
        storage: PromptStorage::Prompt,
        default_content: include_str!("../../resources/chaojizhiti/v0.97.0/lead.md"),
    },
    PromptDefinition {
        name: "agent_team",
        label: "团队成员",
        description: "团队成员的通信、任务与工作目录规则。",
        category: "运行模板",
        storage: PromptStorage::Prompt,
        default_content: include_str!("../../resources/chaojizhiti/v0.97.0/agent_team.md"),
    },
    PromptDefinition {
        name: "subagent",
        label: "子智体追加规则",
        description: "嵌套子智体继承主上下文时追加的规则。",
        category: "运行模板",
        storage: PromptStorage::Prompt,
        default_content: include_str!("../../resources/chaojizhiti/v0.97.0/subagent.md"),
    },
    PromptDefinition {
        name: "worktree",
        label: "工作树规则",
        description: "团队成员在独立 Git worktree 中工作时的约束。",
        category: "运行模板",
        storage: PromptStorage::Prompt,
        default_content: include_str!("../../resources/chaojizhiti/v0.97.0/worktree.md"),
    },
    PromptDefinition {
        name: "compaction",
        label: "会话压缩",
        description: "长会话压缩时生成摘要的用户提示词模板。",
        category: "运行模板",
        storage: PromptStorage::Prompt,
        default_content: include_str!("../../resources/chaojizhiti/v0.97.0/compaction.md"),
    },
    PromptDefinition {
        name: "compaction_system",
        label: "会话压缩系统词",
        description: "长会话压缩模型使用的系统提示词。",
        category: "运行模板",
        storage: PromptStorage::Prompt,
        default_content: include_str!("../../resources/chaojizhiti/v0.97.0/compaction_system.md"),
    },
    PromptDefinition {
        name: "workflow_author",
        label: "工作流作者",
        description: "让模型编写 chaojizhiti JavaScript 工作流时使用的系统提示词。",
        category: "运行模板",
        storage: PromptStorage::Prompt,
        default_content: include_str!("../../resources/chaojizhiti/v0.97.0/workflow_author.md"),
    },
    PromptDefinition {
        name: "dream",
        label: "Dream 知识整理",
        description: "整理会话与 KMS、提炼长期洞察的内置子智体。",
        category: "内置子智体",
        storage: PromptStorage::Agent,
        default_content: include_str!("../../resources/chaojizhiti/v0.97.0/dream.md"),
    },
    PromptDefinition {
        name: "translator",
        label: "翻译子智体",
        description: "文件和文本翻译任务使用的内置子智体。",
        category: "内置子智体",
        storage: PromptStorage::Agent,
        default_content: include_str!("../../resources/chaojizhiti/v0.97.0/translator.md"),
    },
    PromptDefinition {
        name: "summarizer",
        label: "摘要子智体",
        description: "内容摘要与结构化提炼使用的内置子智体。",
        category: "内置子智体",
        storage: PromptStorage::Agent,
        default_content: include_str!("../../resources/chaojizhiti/v0.97.0/summarizer.md"),
    },
    PromptDefinition {
        name: "content-extractor",
        label: "内容提取子智体",
        description: "从文件中提取结构化内容的内置子智体。",
        category: "内置子智体",
        storage: PromptStorage::Agent,
        default_content: include_str!("../../resources/chaojizhiti/v0.97.0/content-extractor.md"),
    },
    PromptDefinition {
        name: "kms-linker",
        label: "知识关联子智体",
        description: "为 KMS 页面建立引用和关联的内置子智体。",
        category: "内置子智体",
        storage: PromptStorage::Agent,
        default_content: include_str!("../../resources/chaojizhiti/v0.97.0/kms-linker.md"),
    },
    PromptDefinition {
        name: "kms-reconcile",
        label: "知识冲突整理",
        description: "识别并整理 KMS 冲突、历史信息的内置子智体。",
        category: "内置子智体",
        storage: PromptStorage::Agent,
        default_content: include_str!("../../resources/chaojizhiti/v0.97.0/kms-reconcile.md"),
    },
    PromptDefinition {
        name: "kms-maintain",
        label: "知识库维护",
        description: "维护 KMS 页面、来源与失效引用的内置子智体。",
        category: "内置子智体",
        storage: PromptStorage::Agent,
        default_content: include_str!("../../resources/chaojizhiti/v0.97.0/kms-maintain.md"),
    },
];

pub(super) fn migrate_prompt_brand_references(root: &Path) -> Result<(), String> {
    const WORKFLOW_COMPAT_DECLARATION: &str =
        "const chaojizhiti = globalThis[String.fromCharCode(116, 104, 99, 108, 97, 119, 115)];";
    let project = root
        .parent()
        .ok_or_else(|| "超级智体提示词工作区缺少项目根目录。".to_string())?;
    let templates = root.join("prompt-templates");
    validate_managed_target(project, &templates, true)?;
    if !templates.is_dir() {
        return Ok(());
    }
    for entry in
        fs::read_dir(&templates).map_err(|error| format!("读取超级智体提示词目录失败：{error}"))?
    {
        let path = entry
            .map_err(|error| format!("读取超级智体提示词条目失败：{error}"))?
            .path();
        validate_managed_target(project, &path, false)?;
        if path.extension().and_then(|value| value.to_str()) != Some("md") {
            continue;
        }
        let original =
            read_text_file(&path).map_err(|error| format!("读取超级智体提示词失败：{error}"))?;
        let mut migrated = original
            .replace(LEGACY_WORKSPACE_DIR, CHAOJIZHITI_WORKSPACE_DIR)
            .replace("thClaws", "超级智体")
            .replace("thclaws.subagent", "chaojizhiti.subagent")
            .replace("thclaws.*", "chaojizhiti.*")
            .replace("const chaojizhiti = thclaws;", WORKFLOW_COMPAT_DECLARATION)
            .replace("THCLAWS_", "CHAOJIZHITI_")
            .replace("thclaws", "chaojizhiti");
        if migrated.contains("chaojizhiti.subagent")
            && !migrated.contains(WORKFLOW_COMPAT_DECLARATION)
        {
            migrated = format!(
                "超级智体工作流兼容声明（生成脚本时必须放在第一行）：\n\n```js\n{WORKFLOW_COMPAT_DECLARATION}\n```\n\n{migrated}"
            );
        }
        if migrated != original {
            write_text_file(&path, &migrated)
                .map_err(|error| format!("升级超级智体提示词失败：{error}"))?;
            validate_managed_target(project, &path, false)?;
        }
    }
    Ok(())
}

pub(super) fn prompt_definition(name: &str) -> Result<&'static PromptDefinition, String> {
    PROMPT_DEFINITIONS
        .iter()
        .find(|definition| definition.name == name)
        .ok_or_else(|| format!("未知提示词：{name}"))
}

pub(super) fn prompt_path(project: &Path, definition: &PromptDefinition) -> PathBuf {
    let directory = match definition.storage {
        PromptStorage::Prompt => "prompt",
        PromptStorage::Agent => "agents",
    };
    chaojizhiti_dir(project)
        .join(directory)
        .join(format!("{}.md", definition.name))
}

pub(super) fn prompt_template_path(project: &Path, definition: &PromptDefinition) -> PathBuf {
    chaojizhiti_dir(project)
        .join("prompt-templates")
        .join(format!("{}.md", definition.name))
}

pub(super) fn prompt_variables_path(project: &Path) -> PathBuf {
    chaojizhiti_dir(project)
        .join("prompt")
        .join("variables.json")
}

pub(super) fn prompt_base_content(definition: &PromptDefinition) -> String {
    definition.default_content.replace("{product}", "超级智体")
}

pub(super) fn prompt_default_content(definition: &PromptDefinition) -> String {
    let mut content = prompt_base_content(definition);
    if !content.contains("{{assistant_name}}") || !content.contains("{{user_name}}") {
        content.push_str(PROJECT_NAMING_TEMPLATE);
    }
    content
}

pub(super) fn upgrade_builtin_prompt_source(
    definition: &PromptDefinition,
    source: String,
) -> String {
    let source_hash = format!("{:x}", Sha256::digest(source.as_bytes()));
    let is_legacy_builtin = LEGACY_BUILTIN_PROMPT_HASHES
        .iter()
        .any(|(name, hash)| *name == definition.name && *hash == source_hash);
    if source == prompt_base_content(definition) || is_legacy_builtin {
        prompt_default_content(definition)
    } else {
        source
    }
}

pub(super) fn validate_prompt_address(value: &str, label: &str) -> Result<String, String> {
    let value = value.trim();
    if value.is_empty() {
        return Err(format!("{label}不能为空。"));
    }
    if value.len() > 80 || value.chars().any(char::is_control) {
        return Err(format!(
            "{label}不能超过 80 个字符，也不能包含换行或控制字符。"
        ));
    }
    Ok(value.to_string())
}

pub(super) fn read_prompt_variables(project: &Path) -> Result<AgentPromptVariablesInfo, String> {
    let path = prompt_variables_path(project);
    let value = read_json(&path, json!({}))?;
    if !value.is_object() {
        return Err("提示词称呼设置必须是 JSON 对象。".into());
    }
    let assistant_name = value
        .get("assistantName")
        .and_then(Value::as_str)
        .unwrap_or(DEFAULT_ASSISTANT_NAME)
        .trim()
        .to_string();
    let user_name = value
        .get("userName")
        .and_then(Value::as_str)
        .unwrap_or(DEFAULT_USER_NAME)
        .trim()
        .to_string();
    Ok(AgentPromptVariablesInfo {
        assistant_name: if assistant_name.is_empty() {
            DEFAULT_ASSISTANT_NAME.into()
        } else {
            assistant_name
        },
        user_name: if user_name.is_empty() {
            DEFAULT_USER_NAME.into()
        } else {
            user_name
        },
        path: user_visible_path(&path),
    })
}

pub(super) fn prompt_source_content(
    project: &Path,
    definition: &PromptDefinition,
) -> Result<String, String> {
    let template_path = prompt_template_path(project, definition);
    validate_managed_target(project, &template_path, true)?;
    if template_path.is_file() {
        let source =
            read_text_file(&template_path).map_err(|e| format!("读取项目提示词模板失败：{e}"))?;
        let upgraded = upgrade_builtin_prompt_source(definition, source.clone());
        if upgraded != source {
            write_text_file(&template_path, &upgraded)
                .map_err(|e| format!("升级内置提示词模板失败：{e}"))?;
            validate_managed_target(project, &template_path, false)?;
        }
        return Ok(upgraded);
    }
    let runtime_path = prompt_path(project, definition);
    validate_managed_target(project, &runtime_path, true)?;
    if runtime_path.is_file() {
        let source =
            read_text_file(&runtime_path).map_err(|e| format!("读取项目提示词失败：{e}"))?;
        return Ok(upgrade_builtin_prompt_source(definition, source));
    }
    Ok(prompt_default_content(definition))
}

pub(super) fn render_prompt_content(source: &str, variables: &AgentPromptVariablesInfo) -> String {
    let mut source_with_naming = source.to_string();
    if !source.contains("{{assistant_name}}") || !source.contains("{{user_name}}") {
        source_with_naming.push_str(PROJECT_NAMING_TEMPLATE);
    }

    let mut rendered = source_with_naming;
    if !variables.assistant_name.is_empty() {
        rendered = rendered.replace("{{assistant_name}}", &variables.assistant_name);
    }
    if !variables.user_name.is_empty() {
        rendered = rendered.replace("{{user_name}}", &variables.user_name);
    }

    rendered
}

pub(super) fn unresolved_prompt_variables(content: &str) -> Vec<String> {
    let mut unresolved = BTreeSet::new();
    let mut remainder = content;
    while let Some(start) = remainder.find("{{") {
        let after_start = &remainder[start + 2..];
        let Some(end) = after_start.find("}}") else {
            break;
        };
        let name = after_start[..end].trim();
        if !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            unresolved.insert(name.to_string());
        }
        remainder = &after_start[end + 2..];
    }
    unresolved.into_iter().collect()
}

pub(super) fn compile_prompt(
    project: &Path,
    definition: &PromptDefinition,
    source: &str,
    variables: &AgentPromptVariablesInfo,
) -> Result<String, String> {
    let rendered = render_prompt_content(source, variables);
    let path = prompt_path(project, definition);
    validate_managed_target(project, &path, true)?;
    write_text_file(&path, &rendered).map_err(|e| format!("生成运行时提示词失败：{e}"))?;
    validate_managed_target(project, &path, false)?;
    Ok(rendered)
}

pub(super) fn prompt_info(
    project: &Path,
    definition: &PromptDefinition,
    variables: &AgentPromptVariablesInfo,
) -> Result<AgentPromptInfo, String> {
    let path = prompt_path(project, definition);
    let default_content = prompt_default_content(definition);
    let content = prompt_source_content(project, definition)?;
    let rendered_content = render_prompt_content(&content, variables);
    let unresolved_variables = unresolved_prompt_variables(&rendered_content);
    Ok(AgentPromptInfo {
        name: definition.name.into(),
        label: definition.label.into(),
        description: definition.description.into(),
        category: definition.category.into(),
        uses_builtin: content == default_content,
        content,
        rendered_content,
        default_content,
        unresolved_variables,
        path: user_visible_path(&path),
    })
}

pub(super) fn save_prompt_variables(
    project: &Path,
    assistant_name: &str,
    user_name: &str,
) -> Result<AgentPromptVariablesInfo, String> {
    let variables = AgentPromptVariablesInfo {
        assistant_name: validate_prompt_address(assistant_name, "AI 名称")?,
        user_name: validate_prompt_address(user_name, "用户称呼")?,
        path: user_visible_path(&prompt_variables_path(project)),
    };
    write_json(
        &prompt_variables_path(project),
        &json!({
            "assistantName": variables.assistant_name,
            "userName": variables.user_name,
        }),
    )?;

    sync_prompt_runtime_outputs(project, &variables)?;

    Ok(variables)
}

pub(super) fn sync_prompt_runtime_outputs(
    project: &Path,
    variables: &AgentPromptVariablesInfo,
) -> Result<(), String> {
    for definition in PROMPT_DEFINITIONS {
        let template_path = prompt_template_path(project, definition);
        let runtime_path = prompt_path(project, definition);
        validate_managed_target(project, &template_path, true)?;
        validate_managed_target(project, &runtime_path, true)?;
        let source = if template_path.is_file() {
            let source = read_text_file(&template_path)
                .map_err(|e| format!("读取项目提示词模板失败：{e}"))?;
            let upgraded = upgrade_builtin_prompt_source(definition, source.clone());
            if upgraded != source {
                write_text_file(&template_path, &upgraded)
                    .map_err(|e| format!("升级内置提示词模板失败：{e}"))?;
                validate_managed_target(project, &template_path, false)?;
            }
            upgraded
        } else if runtime_path.is_file() {
            let legacy =
                read_text_file(&runtime_path).map_err(|e| format!("迁移项目提示词失败：{e}"))?;
            let upgraded = upgrade_builtin_prompt_source(definition, legacy);
            write_text_file(&template_path, &upgraded)
                .map_err(|e| format!("保存项目提示词模板失败：{e}"))?;
            validate_managed_target(project, &template_path, false)?;
            upgraded
        } else {
            let builtin = prompt_default_content(definition);
            write_text_file(&template_path, &builtin)
                .map_err(|e| format!("创建内置提示词模板失败：{e}"))?;
            validate_managed_target(project, &template_path, false)?;
            builtin
        };
        compile_prompt(project, definition, &source, variables)?;
    }
    Ok(())
}

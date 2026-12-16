use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};

use tauri::{AppHandle, Manager};
use uuid::Uuid;

use super::{
    prompt_store::{
        compile_prompt, migrate_prompt_brand_references, prompt_source_content,
        prompt_variables_path, read_prompt_variables, sync_prompt_runtime_outputs,
        DEFAULT_ASSISTANT_NAME, DEFAULT_USER_NAME, PROMPT_DEFINITIONS,
    },
    support::{
        checked_metadata, copy_if_exists, read_json, replace_directory, user_visible_path,
        write_json,
    },
    workspace::{chaojizhiti_dir, ensure_project_layout, read_settings, validate_managed_target},
};

const GLOBAL_WORKSPACE_VERSION: u64 = 4;
const BUILTIN_SKILLS_VERSION: u64 = 2;

pub(super) struct BuiltinSkillDefinition {
    pub(super) name: &'static str,
    pub(super) content: &'static str,
}

pub(super) const BUILTIN_SKILLS: &[BuiltinSkillDefinition] = &[
    BuiltinSkillDefinition {
        name: "extract-and-save",
        content: include_str!(
            "../../resources/chaojizhiti/v0.97.0/skills/extract-and-save/SKILL.md"
        ),
    },
    BuiltinSkillDefinition {
        name: "gui-shell",
        content: include_str!("../../resources/chaojizhiti/v0.97.0/skills/gui-shell/SKILL.md"),
    },
];

fn archived_skills_directory(global: &Path) -> PathBuf {
    chaojizhiti_dir(global).join("state/archived-skills")
}

fn ensure_archived_skills_directory(global: &Path) -> Result<PathBuf, String> {
    let archive_root = archived_skills_directory(global);
    validate_managed_target(global, &archive_root, true)?;
    if !archive_root.exists() {
        fs::create_dir_all(&archive_root)
            .map_err(|error| format!("创建超级智体 Skills 归档目录失败：{error}"))?;
    }
    validate_managed_target(global, &archive_root, false)?;
    Ok(archive_root)
}

fn active_builtin_skills_are_exact(global: &Path, root: &Path) -> Result<bool, String> {
    let Some(root_metadata) = checked_metadata(root, "超级智体内置 Skills 目录")? else {
        return Ok(false);
    };
    if !root_metadata.is_dir() {
        return Ok(false);
    }
    validate_managed_target(global, root, false)?;

    let mut found = vec![false; BUILTIN_SKILLS.len()];
    for entry in
        fs::read_dir(root).map_err(|error| format!("读取超级智体内置 Skills 目录失败：{error}"))?
    {
        let entry = entry.map_err(|error| format!("读取超级智体内置 Skill 失败：{error}"))?;
        let name = entry
            .file_name()
            .into_string()
            .map_err(|_| "超级智体内置 Skill 名称必须是 UTF-8。".to_string())?;
        let path = entry.path();
        let metadata = checked_metadata(&path, "超级智体内置 Skill")?
            .ok_or_else(|| "超级智体内置 Skill 在检查期间消失。".to_string())?;
        if name == ".builtin-skills.json" {
            if !metadata.is_file() {
                return Ok(false);
            }
            continue;
        }
        let Some((index, definition)) = BUILTIN_SKILLS
            .iter()
            .enumerate()
            .find(|(_, definition)| definition.name == name)
        else {
            return Ok(false);
        };
        if !metadata.is_dir() || found[index] {
            return Ok(false);
        }
        validate_managed_target(global, &path, false)?;

        let entries = fs::read_dir(&path)
            .map_err(|error| format!("读取超级智体内置 Skill 目录失败：{error}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("读取超级智体内置 Skill 条目失败：{error}"))?;
        if entries.len() != 1 || entries[0].file_name() != "SKILL.md" {
            return Ok(false);
        }
        let manifest = entries[0].path();
        let manifest_metadata = checked_metadata(&manifest, "超级智体内置 SKILL.md")?
            .ok_or_else(|| "超级智体内置 SKILL.md 在检查期间消失。".to_string())?;
        if !manifest_metadata.is_file() {
            return Ok(false);
        }
        validate_managed_target(global, &manifest, false)?;
        let content = fs::read_to_string(&manifest)
            .map_err(|error| format!("读取超级智体内置 SKILL.md 失败：{error}"))?;
        if content != definition.content {
            return Ok(false);
        }
        found[index] = true;
    }
    Ok(found.into_iter().all(|value| value))
}

fn archive_active_skills(global: &Path, root: &Path) -> Result<Option<PathBuf>, String> {
    if checked_metadata(root, "超级智体 Skills 目录")?.is_none() {
        return Ok(None);
    }
    validate_managed_target(global, root, false)?;
    let archive_root = ensure_archived_skills_directory(global)?;
    let archive = archive_root.join(format!("active-skills-{}", Uuid::new_v4()));
    validate_managed_target(global, &archive, true)?;
    fs::rename(root, &archive).map_err(|error| format!("归档旧超级智体 Skills 失败：{error}"))?;
    validate_managed_target(global, &archive, false)?;
    Ok(Some(archive))
}

fn write_builtin_skills(global: &Path, root: &Path) -> Result<(), String> {
    validate_managed_target(global, root, true)?;
    fs::create_dir(root).map_err(|error| format!("创建超级智体内置 Skills 目录失败：{error}"))?;
    validate_managed_target(global, root, false)?;

    for definition in BUILTIN_SKILLS {
        let directory = root.join(definition.name);
        let manifest = directory.join("SKILL.md");
        validate_managed_target(global, &directory, true)?;
        fs::create_dir(&directory)
            .map_err(|error| format!("创建超级智体内置 Skill 目录失败：{error}"))?;
        validate_managed_target(global, &directory, false)?;
        super::support::write_text_file(&manifest, definition.content)
            .map_err(|error| format!("写入超级智体内置 Skill 失败：{error}"))?;
        validate_managed_target(global, &manifest, false)?;
    }

    Ok(())
}

fn write_builtin_skills_marker(global: &Path, root: &Path) -> Result<(), String> {
    let marker = root.join(".builtin-skills.json");
    validate_managed_target(global, &marker, true)?;
    write_json(
        &marker,
        &json!({
            "version": BUILTIN_SKILLS_VERSION,
            "product": "chaojizhiti",
            "readOnly": true,
            "skills": BUILTIN_SKILLS
                .iter()
                .map(|definition| definition.name)
                .collect::<Vec<_>>(),
        }),
    )?;
    validate_managed_target(global, &marker, false)
}

/// Keep the active scan directory sealed to the two product-owned Skills.
/// Any prior custom, disabled, or modified content is preserved under state,
/// outside every directory scanned by the sidecar, before the bundled bytes
/// are restored from the compile-time resources.
pub(super) fn initialize_global_builtin_skills(global: &Path) -> Result<(), String> {
    let root = global_skills_directory(global);
    if !active_builtin_skills_are_exact(global, &root)? {
        archive_active_skills(global, &root)?;
        write_builtin_skills(global, &root)?;
    }

    write_builtin_skills_marker(global, &root)
}

pub(super) fn global_skills_directory(global: &Path) -> PathBuf {
    chaojizhiti_dir(global).join("skills")
}

pub(super) fn global_runtime_home(global: &Path) -> PathBuf {
    chaojizhiti_dir(global).join("state/runtime-home")
}

pub(super) fn ensure_global_workspace_root(app_data: &Path) -> Result<PathBuf, String> {
    fs::create_dir_all(app_data)
        .map_err(|error| format!("创建 chaojizhiti 应用数据目录失败：{error}"))?;
    let app_data = fs::canonicalize(app_data)
        .map_err(|error| format!("规范化 chaojizhiti 应用数据目录失败：{error}"))?;
    let app_data_metadata = checked_metadata(&app_data, "chaojizhiti 应用数据目录")?
        .ok_or_else(|| "chaojizhiti 应用数据目录不存在。".to_string())?;
    if !app_data_metadata.is_dir() {
        return Err("chaojizhiti 应用数据路径必须是目录。".into());
    }

    let global = app_data.join("chaojizhiti-global");
    match checked_metadata(&global, "chaojizhiti 全局数据目录")? {
        Some(metadata) if metadata.is_dir() => {}
        Some(_) => return Err("chaojizhiti 全局数据路径必须是目录。".into()),
        None => fs::create_dir(&global)
            .map_err(|error| format!("创建 chaojizhiti 全局数据目录失败：{error}"))?,
    }
    let metadata = checked_metadata(&global, "chaojizhiti 全局数据目录")?
        .ok_or_else(|| "chaojizhiti 全局数据目录不存在。".to_string())?;
    if !metadata.is_dir() {
        return Err("chaojizhiti 全局数据路径必须是目录。".into());
    }
    let global = fs::canonicalize(&global)
        .map_err(|error| format!("规范化 chaojizhiti 全局数据目录失败：{error}"))?;
    if global == app_data || !global.starts_with(&app_data) {
        return Err("chaojizhiti 全局数据目录超出应用数据目录。".into());
    }
    ensure_project_layout(&global)?;
    Ok(global)
}

fn global_workspace_path(app: &AppHandle) -> Result<PathBuf, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位 chaojizhiti 全局数据目录：{error}"))?;
    ensure_global_workspace_root(&app_data)
}

pub(super) fn initialize_global_prompt_variables(
    global: &Path,
    project: &Path,
) -> Result<(), String> {
    let global_variables = prompt_variables_path(global);
    validate_managed_target(global, &global_variables, true)?;
    if !global_variables.is_file() {
        copy_if_exists(&prompt_variables_path(project), &global_variables)?;
    }
    if !global_variables.is_file() {
        write_json(
            &global_variables,
            &json!({
                "assistantName": DEFAULT_ASSISTANT_NAME,
                "userName": DEFAULT_USER_NAME,
            }),
        )?;
    }
    validate_managed_target(global, &global_variables, false)
}

pub(super) fn ensure_global_workspace(app: &AppHandle, project: &Path) -> Result<PathBuf, String> {
    let global = global_workspace_path(app)?;
    let marker = chaojizhiti_dir(&global).join("global-workspace.json");
    validate_managed_target(&global, &marker, true)?;
    if marker.is_file() {
        let global_mcp = chaojizhiti_dir(&global).join("mcp.json");
        if checked_metadata(&global_mcp, "超级智体全局 MCP 配置")?.is_none() {
            copy_if_exists(&chaojizhiti_dir(project).join("mcp.json"), &global_mcp)?;
        }
        migrate_prompt_brand_references(&chaojizhiti_dir(&global))?;
        initialize_global_builtin_skills(&global)?;
        let mut metadata = read_json(&marker, json!({}))?;
        metadata["version"] = Value::Number(GLOBAL_WORKSPACE_VERSION.into());
        metadata["product"] = Value::String("chaojizhiti".into());
        write_json(&marker, &metadata)?;
        validate_managed_target(&global, &marker, false)?;
        return Ok(global);
    }

    let project_root = chaojizhiti_dir(project);
    let global_root = chaojizhiti_dir(&global);
    for relative in ["settings.json", "mcp.json", "state/kms", "prompt-templates"] {
        copy_if_exists(&project_root.join(relative), &global_root.join(relative))?;
    }
    initialize_global_prompt_variables(&global, project)?;
    migrate_prompt_brand_references(&global_root)?;
    initialize_global_builtin_skills(&global)?;
    write_json(
        &marker,
        &json!({
            "version": GLOBAL_WORKSPACE_VERSION,
            "product": "chaojizhiti",
            "migratedFrom": user_visible_path(project),
        }),
    )?;
    validate_managed_target(&global, &marker, false)?;
    Ok(global)
}

fn backup_project_resources_once(project: &Path) -> Result<(), String> {
    let root = chaojizhiti_dir(project);
    let marker = root.join("global-resources-v2.json");
    validate_managed_target(project, &marker, true)?;
    if marker.is_file() {
        return Ok(());
    }
    let backup = root.join("project-resource-backup-v2");
    validate_managed_target(project, &backup, true)?;
    for relative in [
        "settings.json",
        "mcp.json",
        "state/kms",
        "prompt-templates",
        "prompt/variables.json",
    ] {
        copy_if_exists(&root.join(relative), &backup.join(relative))?;
    }
    write_json(
        &marker,
        &json!({
            "version": GLOBAL_WORKSPACE_VERSION,
            "globalResources": ["mcp", "skills", "kms", "prompts"],
        }),
    )?;
    validate_managed_target(project, &marker, false)
}

pub(super) fn sync_global_resources_to_project(
    app: &AppHandle,
    project: &Path,
) -> Result<PathBuf, String> {
    let global = ensure_global_workspace(app, project)?;
    sync_global_resources_from_workspace(&global, project)?;
    Ok(global)
}

pub(super) fn sync_global_resources_from_workspace(
    global: &Path,
    project: &Path,
) -> Result<(), String> {
    backup_project_resources_once(project)?;
    let global_root = chaojizhiti_dir(global);
    let project_root = chaojizhiti_dir(project);

    copy_if_exists(
        &global_root.join("mcp.json"),
        &project_root.join("mcp.json"),
    )?;

    replace_directory(
        &global_root.join("state/kms"),
        &project_root.join("state/kms"),
    )?;

    let global_settings = read_settings(global)?;
    let mut project_settings = read_settings(project)?;
    if let Some(kms) = global_settings.get("kms") {
        project_settings["kms"] = kms.clone();
    } else if let Some(settings) = project_settings.as_object_mut() {
        settings.remove("kms");
    }
    write_json(&project_root.join("settings.json"), &project_settings)?;

    let variables = read_prompt_variables(global)?;
    sync_prompt_runtime_outputs(global, &variables)?;
    write_json(
        &prompt_variables_path(project),
        &json!({
            "assistantName": variables.assistant_name,
            "userName": variables.user_name,
        }),
    )?;
    for definition in PROMPT_DEFINITIONS {
        let source = prompt_source_content(global, definition)?;
        compile_prompt(project, definition, &source, &variables)?;
    }
    Ok(())
}

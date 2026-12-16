use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    collections::BTreeSet,
    fs,
    io::{Cursor, Read, Write},
    path::{Component, Path, PathBuf},
};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

use super::{
    global_resources::{
        ensure_global_workspace_root, initialize_global_builtin_skills, BUILTIN_SKILLS,
    },
    runtime::AgentRuntimeState,
    support::{
        canonical_import_source, canonical_project, checked_metadata, copy_tree, read_json,
        read_text_file, user_visible_path, validate_segment, write_json, write_text_file,
    },
    types::{
        AgentProjectRequest, AgentSkillImportRequest, AgentSkillImportResult,
        AgentSkillRemoveRequest, AgentSkillSaveRequest, AgentSkillSummary,
    },
    workspace::{chaojizhiti_dir, validate_managed_target},
};

const USER_SKILL_SCHEMA: &str = "chaojizhiti.user-skill/v1";
const MAX_SKILL_NAME_CHARS: usize = 80;
const MAX_SKILL_MD_BYTES: u64 = 512 * 1024;
const MAX_SKILL_TOTAL_BYTES: u64 = 10 * 1024 * 1024;
const MAX_SKILL_FILES: usize = 200;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UserSkillMeta {
    schema: String,
    name: String,
    enabled: bool,
    source: String,
    installed_at: String,
    updated_at: String,
}

pub(super) fn builtin_skill_summaries() -> Vec<AgentSkillSummary> {
    BUILTIN_SKILLS
        .iter()
        .map(|definition| AgentSkillSummary {
            name: definition.name.to_string(),
            enabled: true,
            content: definition.content.to_string(),
            path: format!("builtin://skills/{}/SKILL.md", definition.name),
            source: "builtin".into(),
            editable: false,
            valid: true,
            error: None,
        })
        .collect()
}

pub(super) fn builtin_skill_names() -> BTreeSet<String> {
    BUILTIN_SKILLS
        .iter()
        .map(|definition| definition.name.to_string())
        .collect()
}

pub(super) fn global_user_skills_directory(global: &Path) -> PathBuf {
    chaojizhiti_dir(global).join("user-skills")
}

pub(super) fn global_managed_skills_directory(global: &Path) -> PathBuf {
    chaojizhiti_dir(global).join("state/managed-skills")
}

fn archived_user_skills_directory(global: &Path) -> PathBuf {
    chaojizhiti_dir(global).join("state/archived-user-skills")
}

fn import_temp_directory(global: &Path) -> PathBuf {
    chaojizhiti_dir(global).join("state/import-skill-temp")
}

fn now_timestamp() -> String {
    chrono::Utc::now().to_rfc3339()
}

fn ensure_global_for_skills(app: &AppHandle) -> Result<PathBuf, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位超级智体全局 Skills 目录：{error}"))?;
    let global = ensure_global_workspace_root(&app_data)?;
    initialize_global_builtin_skills(&global)?;
    let user_root = global_user_skills_directory(&global);
    validate_managed_target(&global, &user_root, true)?;
    fs::create_dir_all(&user_root)
        .map_err(|error| format!("创建用户自定义 Skills 目录失败：{error}"))?;
    validate_managed_target(&global, &user_root, false)?;
    Ok(global)
}

fn validate_skill_name(value: &str) -> Result<String, String> {
    let name = validate_segment(value, "Skill")?;
    if name.chars().count() > MAX_SKILL_NAME_CHARS
        || name.starts_with('.')
        || name.contains("..")
        || !name.chars().all(|character| {
            character.is_ascii_alphanumeric() || character == '-' || character == '_'
        })
    {
        return Err("Skill 名称只能包含字母、数字、短横线和下划线，且最多 80 个字符。".into());
    }
    Ok(name)
}

fn ensure_not_builtin(name: &str) -> Result<(), String> {
    if BUILTIN_SKILLS
        .iter()
        .any(|definition| definition.name.eq_ignore_ascii_case(name))
    {
        return Err("自定义 Skill 不能覆盖产品内置 Skill。".into());
    }
    Ok(())
}

fn skill_meta_path(directory: &Path) -> PathBuf {
    directory.join(".skill.json")
}

fn skill_manifest_path(directory: &Path) -> PathBuf {
    directory.join("SKILL.md")
}

fn read_user_skill_meta(directory: &Path, name: &str) -> Result<UserSkillMeta, String> {
    let fallback = json!({
        "schema": USER_SKILL_SCHEMA,
        "name": name,
        "enabled": true,
        "source": "legacy",
        "installedAt": now_timestamp(),
        "updatedAt": now_timestamp(),
    });
    let value = read_json(&skill_meta_path(directory), fallback)?;
    let mut meta: UserSkillMeta =
        serde_json::from_value(value).map_err(|error| format!("用户 Skill 元数据无效：{error}"))?;
    if meta.schema != USER_SKILL_SCHEMA {
        meta.schema = USER_SKILL_SCHEMA.into();
    }
    meta.name = validate_skill_name(&meta.name)?;
    if meta.name != name {
        return Err("用户 Skill 元数据名称与目录名称不一致。".into());
    }
    Ok(meta)
}

fn ensure_user_skill_registered(directory: &Path, name: &str) -> Result<(), String> {
    if checked_metadata(&skill_meta_path(directory), "用户 Skill 元数据")?.is_some() {
        return Ok(());
    }
    validate_skill_tree(directory)?;
    let now = now_timestamp();
    write_user_skill_meta(
        directory,
        &UserSkillMeta {
            schema: USER_SKILL_SCHEMA.into(),
            name: name.to_string(),
            enabled: true,
            source: "global-folder".into(),
            installed_at: now.clone(),
            updated_at: now,
        },
    )
}

fn write_user_skill_meta(directory: &Path, meta: &UserSkillMeta) -> Result<(), String> {
    write_json(
        &skill_meta_path(directory),
        &json!({
            "schema": meta.schema,
            "name": meta.name,
            "enabled": meta.enabled,
            "source": meta.source,
            "installedAt": meta.installed_at,
            "updatedAt": meta.updated_at,
        }),
    )
}

fn validate_skill_tree(root: &Path) -> Result<(), String> {
    let root_metadata = checked_metadata(root, "Skill 目录")?
        .ok_or_else(|| format!("Skill 目录不存在：{}", root.display()))?;
    if !root_metadata.is_dir() {
        return Err("Skill 必须是目录。".into());
    }
    let canonical_root =
        fs::canonicalize(root).map_err(|error| format!("规范化 Skill 目录失败：{error}"))?;
    let manifest = skill_manifest_path(root);
    let manifest_metadata = checked_metadata(&manifest, "SKILL.md")?
        .ok_or_else(|| "Skill 必须包含 SKILL.md。".to_string())?;
    if !manifest_metadata.is_file() {
        return Err("SKILL.md 必须是普通文件。".into());
    }
    if manifest_metadata.len() > MAX_SKILL_MD_BYTES {
        return Err("SKILL.md 过大，最多允许 512KB。".into());
    }

    fn walk(
        path: &Path,
        canonical_root: &Path,
        files: &mut usize,
        bytes: &mut u64,
    ) -> Result<(), String> {
        let metadata = checked_metadata(path, "Skill 文件")?
            .ok_or_else(|| format!("Skill 文件不存在：{}", path.display()))?;
        let canonical =
            fs::canonicalize(path).map_err(|error| format!("规范化 Skill 文件失败：{error}"))?;
        if canonical != canonical_root && !canonical.starts_with(canonical_root) {
            return Err("Skill 文件不能越过 Skill 目录。".into());
        }
        if metadata.is_dir() {
            for entry in
                fs::read_dir(path).map_err(|error| format!("读取 Skill 目录失败：{error}"))?
            {
                let entry = entry.map_err(|error| format!("读取 Skill 条目失败：{error}"))?;
                walk(&entry.path(), canonical_root, files, bytes)?;
            }
        } else if metadata.is_file() {
            *files += 1;
            *bytes = bytes.saturating_add(metadata.len());
            if *files > MAX_SKILL_FILES {
                return Err(format!(
                    "Skill 文件数量过多，最多允许 {MAX_SKILL_FILES} 个。"
                ));
            }
            if *bytes > MAX_SKILL_TOTAL_BYTES {
                return Err("Skill 总大小过大，最多允许 10MB。".into());
            }
        } else {
            return Err("Skill 只能包含普通文件或目录。".into());
        }
        Ok(())
    }

    let mut files = 0;
    let mut bytes = 0;
    walk(root, &canonical_root, &mut files, &mut bytes)
}

fn user_skill_summary(root: &Path, name: &str) -> AgentSkillSummary {
    let directory = root.join(name);
    let manifest = skill_manifest_path(&directory);
    match (
        read_user_skill_meta(&directory, name),
        validate_skill_tree(&directory),
        read_text_file(&manifest),
    ) {
        (Ok(meta), Ok(()), Ok(content)) => AgentSkillSummary {
            name: name.to_string(),
            enabled: meta.enabled,
            content,
            path: user_visible_path(&manifest),
            source: "custom".into(),
            editable: true,
            valid: true,
            error: None,
        },
        (meta, validation, content) => AgentSkillSummary {
            name: name.to_string(),
            enabled: meta.as_ref().map(|value| value.enabled).unwrap_or(false),
            content: content.unwrap_or_default(),
            path: user_visible_path(&manifest),
            source: "custom".into(),
            editable: true,
            valid: false,
            error: Some(
                meta.err()
                    .or_else(|| validation.err())
                    .unwrap_or_else(|| "用户 Skill 不可用。".into()),
            ),
        },
    }
}

fn list_user_skill_names(global: &Path) -> Result<Vec<String>, String> {
    let root = global_user_skills_directory(global);
    if checked_metadata(&root, "用户自定义 Skills 目录")?.is_none() {
        return Ok(Vec::new());
    }
    let mut names = Vec::new();
    for entry in
        fs::read_dir(&root).map_err(|error| format!("读取用户自定义 Skills 失败：{error}"))?
    {
        let entry = entry.map_err(|error| format!("读取用户自定义 Skill 失败：{error}"))?;
        let name = entry
            .file_name()
            .into_string()
            .map_err(|_| "用户 Skill 名称必须是 UTF-8。".to_string())?;
        if name.starts_with('.') {
            continue;
        }
        let name = validate_skill_name(&name)?;
        ensure_not_builtin(&name)?;
        let metadata = checked_metadata(&entry.path(), "用户自定义 Skill")?
            .ok_or_else(|| "用户自定义 Skill 在检查期间消失。".to_string())?;
        if metadata.is_dir() {
            names.push(name);
        }
    }
    names.sort();
    Ok(names)
}

pub(super) fn user_skill_summaries(global: &Path) -> Result<Vec<AgentSkillSummary>, String> {
    let root = global_user_skills_directory(global);
    Ok(list_user_skill_names(global)?
        .into_iter()
        .map(|name| {
            let directory = root.join(&name);
            let _ = ensure_user_skill_registered(&directory, &name);
            user_skill_summary(&root, &name)
        })
        .collect())
}

fn reset_directory(root_owner: &Path, directory: &Path, label: &str) -> Result<(), String> {
    validate_managed_target(root_owner, directory, true)?;
    if checked_metadata(directory, label)?.is_some() {
        fs::remove_dir_all(directory).map_err(|error| format!("刷新{label}失败：{error}"))?;
    }
    fs::create_dir_all(directory).map_err(|error| format!("创建{label}失败：{error}"))?;
    validate_managed_target(root_owner, directory, false)
}

pub(super) fn sync_managed_skills(global: &Path) -> Result<(PathBuf, BTreeSet<String>), String> {
    initialize_global_builtin_skills(global)?;
    let managed = global_managed_skills_directory(global);
    reset_directory(global, &managed, "超级智体运行 Skills 目录")?;
    for definition in BUILTIN_SKILLS {
        let directory = managed.join(definition.name);
        fs::create_dir_all(&directory)
            .map_err(|error| format!("创建运行内置 Skill 目录失败：{error}"))?;
        write_text_file(&skill_manifest_path(&directory), definition.content)?;
    }

    let user_root = global_user_skills_directory(global);
    let mut allowed = builtin_skill_names();
    for summary in user_skill_summaries(global)? {
        if summary.enabled && summary.valid {
            let source = user_root.join(&summary.name);
            let target = managed.join(&summary.name);
            validate_skill_tree(&source)?;
            copy_tree(&source, &target)?;
            allowed.insert(summary.name);
        }
    }
    Ok((managed, allowed))
}

pub async fn skills_list(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentProjectRequest,
) -> Result<Vec<AgentSkillSummary>, String> {
    canonical_project(&request.project_path)?;
    let global = ensure_global_for_skills(&app)?;
    let mut skills = builtin_skill_summaries();
    skills.extend(user_skill_summaries(&global)?);
    Ok(skills)
}

pub async fn skill_save(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentSkillSaveRequest,
) -> Result<AgentSkillSummary, String> {
    canonical_project(&request.project_path)?;
    let name = validate_skill_name(&request.name)?;
    ensure_not_builtin(&name)?;
    if request.content.as_bytes().len() as u64 > MAX_SKILL_MD_BYTES {
        return Err("SKILL.md 过大，最多允许 512KB。".into());
    }
    let global = ensure_global_for_skills(&app)?;
    let root = global_user_skills_directory(&global);
    let directory = root.join(&name);
    validate_managed_target(&global, &directory, true)?;
    fs::create_dir_all(&directory).map_err(|error| format!("创建用户 Skill 目录失败：{error}"))?;
    validate_managed_target(&global, &directory, false)?;
    let existing_meta = read_user_skill_meta(&directory, &name).ok();
    write_text_file(&skill_manifest_path(&directory), &request.content)?;
    let now = now_timestamp();
    write_user_skill_meta(
        &directory,
        &UserSkillMeta {
            schema: USER_SKILL_SCHEMA.into(),
            name: name.clone(),
            enabled: request.enabled,
            source: existing_meta
                .as_ref()
                .map(|meta| meta.source.clone())
                .unwrap_or_else(|| "manual".into()),
            installed_at: existing_meta
                .map(|meta| meta.installed_at)
                .unwrap_or_else(|| now.clone()),
            updated_at: now,
        },
    )?;
    validate_skill_tree(&directory)?;
    Ok(user_skill_summary(&root, &name))
}

pub async fn skill_remove(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentSkillRemoveRequest,
) -> Result<(), String> {
    canonical_project(&request.project_path)?;
    let name = validate_skill_name(&request.name)?;
    ensure_not_builtin(&name)?;
    let global = ensure_global_for_skills(&app)?;
    let root = global_user_skills_directory(&global);
    let directory = root.join(&name);
    let metadata = checked_metadata(&directory, "用户 Skill")?
        .ok_or_else(|| format!("用户 Skill 不存在：{name}"))?;
    if !metadata.is_dir() {
        return Err("用户 Skill 必须是目录。".into());
    }
    validate_managed_target(&global, &directory, false)?;
    let archive_root = archived_user_skills_directory(&global);
    validate_managed_target(&global, &archive_root, true)?;
    fs::create_dir_all(&archive_root)
        .map_err(|error| format!("创建用户 Skill 归档目录失败：{error}"))?;
    let archive = archive_root.join(format!("{name}-{}", Uuid::new_v4()));
    validate_managed_target(&global, &archive, true)?;
    fs::rename(&directory, &archive).map_err(|error| format!("归档用户 Skill 失败：{error}"))?;
    validate_managed_target(&global, &archive, false)
}

pub(super) fn find_skill_roots(source: &Path) -> Result<Vec<PathBuf>, String> {
    if skill_manifest_path(source).is_file() {
        return Ok(vec![source.to_path_buf()]);
    }
    let mut candidates = Vec::new();
    for entry in
        fs::read_dir(source).map_err(|error| format!("读取 Skill 导入目录失败：{error}"))?
    {
        let entry = entry.map_err(|error| format!("读取 Skill 导入条目失败：{error}"))?;
        let path = entry.path();
        if checked_metadata(&path, "Skill 导入条目")?.is_some_and(|metadata| metadata.is_dir())
            && skill_manifest_path(&path).is_file()
        {
            candidates.push(path);
        }
    }
    candidates.sort();
    if candidates.is_empty() {
        Err("导入目录根部或一级子目录必须包含 SKILL.md。".into())
    } else {
        Ok(candidates)
    }
}

fn safe_zip_path(name: &str) -> Result<PathBuf, String> {
    let normalized = name.replace('\\', "/");
    let path = Path::new(&normalized);
    if path.is_absolute() {
        return Err("Zip 内路径不能是绝对路径。".into());
    }
    let mut output = PathBuf::new();
    for component in path.components() {
        match component {
            Component::Normal(segment) => output.push(segment),
            _ => return Err("Zip 内路径包含非法片段。".into()),
        }
    }
    if output.as_os_str().is_empty() {
        return Err("Zip 内路径不能为空。".into());
    }
    Ok(output)
}

fn extract_zip_to_temp(zip_path: &Path, temp: &Path) -> Result<(), String> {
    let bytes = fs::read(zip_path).map_err(|error| format!("读取 Skill zip 失败：{error}"))?;
    if bytes.len() as u64 > MAX_SKILL_TOTAL_BYTES {
        return Err("Skill zip 过大，最多允许 10MB。".into());
    }
    let cursor = Cursor::new(bytes);
    let mut archive =
        zip::ZipArchive::new(cursor).map_err(|error| format!("Skill zip 无效：{error}"))?;
    if archive.len() > MAX_SKILL_FILES {
        return Err(format!(
            "Skill zip 文件数量过多，最多允许 {MAX_SKILL_FILES} 个。"
        ));
    }
    fs::create_dir_all(temp).map_err(|error| format!("创建 Skill zip 临时目录失败：{error}"))?;
    let mut total = 0_u64;
    for index in 0..archive.len() {
        let mut file = archive
            .by_index(index)
            .map_err(|error| format!("读取 Skill zip 条目失败：{error}"))?;
        let relative = safe_zip_path(file.name())?;
        let target = temp.join(relative);
        if file.is_dir() {
            fs::create_dir_all(&target)
                .map_err(|error| format!("创建 Skill zip 目录失败：{error}"))?;
            continue;
        }
        total = total.saturating_add(file.size());
        if total > MAX_SKILL_TOTAL_BYTES {
            return Err("Skill zip 解压后过大，最多允许 10MB。".into());
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("创建 Skill zip 目标目录失败：{error}"))?;
        }
        let mut output = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&target)
            .map_err(|error| format!("写入 Skill zip 文件失败：{error}"))?;
        let mut buffer = Vec::new();
        file.read_to_end(&mut buffer)
            .map_err(|error| format!("读取 Skill zip 文件失败：{error}"))?;
        output
            .write_all(&buffer)
            .map_err(|error| format!("写入 Skill zip 文件失败：{error}"))?;
    }
    Ok(())
}

pub async fn skill_import(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentSkillImportRequest,
) -> Result<AgentSkillImportResult, String> {
    canonical_project(&request.project_path)?;
    let source = canonical_import_source(&request.source_path, "Skill 导入源")?;
    let global = ensure_global_for_skills(&app)?;
    let user_root = global_user_skills_directory(&global);
    let temp_root = import_temp_directory(&global);
    reset_directory(&global, &temp_root, "Skill 导入临时目录")?;

    let cleanup_temp = |path: &Path| {
        let _ = fs::remove_dir_all(path);
    };
    let import_roots = if source.is_file()
        && source
            .extension()
            .and_then(|value| value.to_str())
            .is_some_and(|extension| extension.eq_ignore_ascii_case("zip"))
    {
        extract_zip_to_temp(&source, &temp_root)?;
        find_skill_roots(&temp_root)?
    } else if source.is_dir() {
        find_skill_roots(&source)?
    } else {
        cleanup_temp(&temp_root);
        return Err("Skill 导入源必须是目录或 zip 文件。".into());
    };
    if request.name.is_some() && import_roots.len() > 1 {
        cleanup_temp(&temp_root);
        return Err("批量导入多个 Skill 时不能手动指定单个 Skill 名称。".into());
    }
    let mut imports = Vec::new();
    for import_root in &import_roots {
        validate_skill_tree(import_root)?;
        let inferred = import_root
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("custom-skill");
        let name = validate_skill_name(request.name.as_deref().unwrap_or(inferred))?;
        ensure_not_builtin(&name)?;
        let target = user_root.join(&name);
        validate_managed_target(&global, &target, true)?;
        if checked_metadata(&target, "用户 Skill 目标")?.is_some() {
            cleanup_temp(&temp_root);
            return Err(format!("用户 Skill 已存在：{name}"));
        }
        imports.push((import_root.clone(), name, target));
    }
    let now = now_timestamp();
    let mut imported = Vec::new();
    for (import_root, name, target) in imports {
        copy_tree(&import_root, &target)?;
        validate_skill_tree(&target)?;
        write_user_skill_meta(
            &target,
            &UserSkillMeta {
                schema: USER_SKILL_SCHEMA.into(),
                name: name.clone(),
                enabled: true,
                source: if source.is_file() {
                    "zip".into()
                } else {
                    "folder".into()
                },
                installed_at: now.clone(),
                updated_at: now.clone(),
            },
        )?;
        imported.push(user_skill_summary(&user_root, &name));
    }
    cleanup_temp(&temp_root);
    Ok(AgentSkillImportResult { skills: imported })
}

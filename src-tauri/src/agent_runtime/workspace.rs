use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

use super::support::{checked_metadata, read_json, user_visible_path, write_json};

pub(super) const CHAOJIZHITI_WORKSPACE_DIR: &str = ".chaojizhiti";
pub(super) const LEGACY_WORKSPACE_DIR: &str = ".thclaws";
pub(super) const PROJECT_WORKSPACES_DIR: &str = "chaojizhiti-projects";
const PROJECT_WORKSPACE_MARKER: &str = "project-workspace.json";
const PROJECT_WORKSPACE_VERSION: u64 = 1;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct ProjectWorkspace {
    pub(super) path: PathBuf,
    pub(super) initialized: bool,
}

const MANAGED_DIRECTORIES: [&str; 8] = [
    "agents",
    "prompt",
    "prompt-templates",
    "state/sessions",
    "state/session-backup",
    "state/kms",
    "state/uploads",
    "state/runtime-home/.config/chaojizhiti",
];

pub(super) fn chaojizhiti_dir(project: &Path) -> PathBuf {
    project.join(CHAOJIZHITI_WORKSPACE_DIR)
}

fn canonical_path_hash(path: &Path) -> String {
    let mut hasher = Sha256::new();
    hasher.update(b"chaojizhiti-project-workspace-v1\0");
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        for unit in path.as_os_str().encode_wide() {
            hasher.update(unit.to_le_bytes());
        }
    }
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        hasher.update(path.as_os_str().as_bytes());
    }
    #[cfg(not(any(unix, windows)))]
    hasher.update(path.to_string_lossy().as_bytes());
    format!("{:x}", hasher.finalize())
}

pub(super) fn project_workspace_path(app_data: &Path, canonical_code_project: &Path) -> PathBuf {
    app_data
        .join(PROJECT_WORKSPACES_DIR)
        .join(canonical_path_hash(canonical_code_project))
}

fn ensure_plain_directory(path: &Path, label: &str, recursive: bool) -> Result<(), String> {
    match checked_metadata(path, label)? {
        Some(metadata) if metadata.is_dir() => return Ok(()),
        Some(_) => return Err(format!("{label}必须是目录：{}", path.display())),
        None => {}
    }
    if recursive {
        fs::create_dir_all(path).map_err(|error| format!("创建{label}失败：{error}"))?;
    } else {
        fs::create_dir(path).map_err(|error| format!("创建{label}失败：{error}"))?;
    }
    let metadata = checked_metadata(path, label)?
        .ok_or_else(|| format!("{label}不存在：{}", path.display()))?;
    if !metadata.is_dir() {
        return Err(format!("{label}必须是目录：{}", path.display()));
    }
    Ok(())
}

fn initialize_project_workspace(
    workspace: &Path,
    canonical_code_project: &Path,
) -> Result<bool, String> {
    let marker = workspace.join(PROJECT_WORKSPACE_MARKER);
    let marker_metadata = checked_metadata(&marker, "项目状态映射标记")?;
    if let Some(metadata) = marker_metadata {
        if !metadata.is_file() {
            return Err("项目状态映射标记必须是普通文件。".into());
        }
        let value = read_json(&marker, json!({}))?;
        let expected = user_visible_path(canonical_code_project);
        if value.get("codeProjectPath").and_then(Value::as_str) != Some(expected.as_str()) {
            return Err("项目状态映射标记与当前代码项目不匹配。".into());
        }
        ensure_project_layout(workspace)?;
        remove_legacy_project_alias(canonical_code_project)?;
        return Ok(true);
    }

    let internal_state = chaojizhiti_dir(workspace);
    let initialized = checked_metadata(&internal_state, "内部项目状态目录")?.is_some();
    let current_state = chaojizhiti_dir(canonical_code_project);
    let current_metadata = checked_metadata(&current_state, "旧代码项目状态目录")?;
    let mut migrated = if let Some(metadata) = current_metadata {
        if !metadata.is_dir() {
            return Err("旧代码项目状态路径必须是目录。".into());
        }
        validate_legacy_tree_without_links(&current_state)?;
        copy_legacy_tree_without_overwrite(&current_state, &internal_state)?;
        true
    } else {
        false
    };

    let historical_state = canonical_code_project.join(LEGACY_WORKSPACE_DIR);
    match fs::symlink_metadata(&historical_state) {
        Ok(metadata) if is_link_or_reparse(&metadata) => {
            // Old product versions created a project junction. Never follow
            // it during import; the branded source above is copied directly.
        }
        Ok(metadata) if metadata.is_dir() => {
            validate_legacy_tree_without_links(&historical_state)?;
            copy_legacy_tree_without_overwrite(&historical_state, &internal_state)?;
            migrated = true;
        }
        Ok(_) => return Err("历史项目状态路径必须是目录。".into()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(format!("读取历史项目状态目录失败：{error}")),
    }

    ensure_project_layout(workspace)?;
    write_json(
        &marker,
        &json!({
            "version": PROJECT_WORKSPACE_VERSION,
            "codeProjectPath": user_visible_path(canonical_code_project),
        }),
    )?;
    remove_legacy_project_alias(canonical_code_project)?;
    Ok(initialized || migrated)
}

fn remove_legacy_project_alias(canonical_code_project: &Path) -> Result<(), String> {
    let alias = canonical_code_project.join(LEGACY_WORKSPACE_DIR);
    let metadata = match fs::symlink_metadata(&alias) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(format!("读取历史运行目录入口失败：{error}")),
    };
    if !is_link_or_reparse(&metadata) {
        return Ok(());
    }
    let current = chaojizhiti_dir(canonical_code_project);
    let Ok(alias_target) = fs::canonicalize(&alias) else {
        return Ok(());
    };
    let Ok(current_target) = fs::canonicalize(&current) else {
        return Ok(());
    };
    if alias_target != current_target {
        return Ok(());
    }
    #[cfg(unix)]
    let result = fs::remove_file(&alias);
    #[cfg(not(unix))]
    let result = fs::remove_dir(&alias);
    match result {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("清理历史运行目录入口失败：{error}")),
    }
}

pub(super) fn ensure_project_workspace(
    app_data: &Path,
    canonical_code_project: &Path,
) -> Result<ProjectWorkspace, String> {
    let canonical_code_project = fs::canonicalize(canonical_code_project)
        .map_err(|error| format!("代码项目路径不可用：{error}"))?;
    let code_metadata = checked_metadata(&canonical_code_project, "代码项目目录")?
        .ok_or_else(|| "代码项目目录不存在。".to_string())?;
    if !code_metadata.is_dir() {
        return Err("代码项目路径必须是目录。".into());
    }

    ensure_plain_directory(app_data, "应用数据目录", true)?;
    let app_data =
        fs::canonicalize(app_data).map_err(|error| format!("规范化应用数据目录失败：{error}"))?;
    let projects_root = app_data.join(PROJECT_WORKSPACES_DIR);
    ensure_plain_directory(&projects_root, "项目状态根目录", false)?;
    let projects_root = fs::canonicalize(&projects_root)
        .map_err(|error| format!("规范化项目状态根目录失败：{error}"))?;
    if projects_root == app_data || !projects_root.starts_with(&app_data) {
        return Err("项目状态根目录超出应用数据目录。".into());
    }

    let workspace = project_workspace_path(&app_data, &canonical_code_project);
    ensure_plain_directory(&workspace, "内部项目工作区", false)?;
    let workspace = fs::canonicalize(&workspace)
        .map_err(|error| format!("规范化内部项目工作区失败：{error}"))?;
    if workspace == projects_root || !workspace.starts_with(&projects_root) {
        return Err("内部项目工作区超出项目状态根目录。".into());
    }
    let initialized = initialize_project_workspace(&workspace, &canonical_code_project)?;
    Ok(ProjectWorkspace {
        path: workspace,
        initialized,
    })
}

fn is_link_or_reparse(metadata: &fs::Metadata) -> bool {
    if metadata.file_type().is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
    }
    #[cfg(not(windows))]
    {
        false
    }
}

fn managed_directory_paths(project: &Path) -> Vec<PathBuf> {
    let root = chaojizhiti_dir(project);
    let mut paths = vec![root.clone()];
    for relative in MANAGED_DIRECTORIES {
        let mut current = root.clone();
        for component in Path::new(relative).components() {
            current.push(component.as_os_str());
            if !paths.contains(&current) {
                paths.push(current.clone());
            }
        }
    }
    paths
}

fn validate_managed_directories(
    project: &Path,
    canonical_project: &Path,
    require_all: bool,
) -> Result<(), String> {
    for path in managed_directory_paths(project) {
        let metadata = match fs::symlink_metadata(&path) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound && !require_all => continue,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Err(format!("超级智体项目目录缺失：{}", path.display()));
            }
            Err(error) => {
                return Err(format!(
                    "读取超级智体项目目录失败（{}）：{error}",
                    path.display()
                ));
            }
        };
        if is_link_or_reparse(&metadata) {
            return Err(format!(
                "超级智体项目目录不能使用符号链接或重解析点：{}",
                path.display()
            ));
        }
        if !metadata.is_dir() {
            return Err(format!("超级智体项目路径必须是目录：{}", path.display()));
        }
        let canonical = fs::canonicalize(&path).map_err(|error| {
            format!("规范化超级智体项目目录失败（{}）：{error}", path.display())
        })?;
        if canonical == canonical_project || !canonical.starts_with(canonical_project) {
            return Err(format!(
                "超级智体项目目录超出项目根目录：{}",
                path.display()
            ));
        }
    }
    Ok(())
}

fn validate_managed_file(path: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Ok(metadata) => {
            if is_link_or_reparse(&metadata) {
                return Err(format!(
                    "超级智体项目文件不能使用符号链接或重解析点：{}",
                    path.display()
                ));
            }
            if !metadata.is_file() {
                return Err(format!("超级智体项目路径必须是文件：{}", path.display()));
            }
            Ok(true)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(format!(
            "读取超级智体项目文件失败（{}）：{error}",
            path.display()
        )),
    }
}

pub(super) fn validate_managed_target(
    project: &Path,
    target: &Path,
    allow_missing_leaf: bool,
) -> Result<(), String> {
    let workspace = chaojizhiti_dir(project);
    let relative = target
        .strip_prefix(&workspace)
        .map_err(|_| format!("超级智体目标路径必须位于工作区内：{}", target.display()))?;
    if relative
        .components()
        .any(|component| !matches!(component, std::path::Component::Normal(_)))
    {
        return Err(format!(
            "超级智体目标路径包含非法路径片段：{}",
            target.display()
        ));
    }

    let canonical_project =
        fs::canonicalize(project).map_err(|error| format!("项目路径不可用：{error}"))?;
    let workspace_metadata = fs::symlink_metadata(&workspace)
        .map_err(|error| format!("读取超级智体工作区失败：{error}"))?;
    if is_link_or_reparse(&workspace_metadata) {
        return Err("超级智体工作区不能使用符号链接或重解析点。".into());
    }
    if !workspace_metadata.is_dir() {
        return Err("超级智体工作区必须是目录。".into());
    }
    let canonical_workspace = fs::canonicalize(&workspace)
        .map_err(|error| format!("规范化超级智体工作区失败：{error}"))?;
    if canonical_workspace == canonical_project
        || !canonical_workspace.starts_with(&canonical_project)
    {
        return Err("超级智体工作区超出项目根目录。".into());
    }

    let components = relative.components().collect::<Vec<_>>();
    let mut current = workspace;
    for (index, component) in components.iter().enumerate() {
        current.push(component.as_os_str());
        let metadata = match fs::symlink_metadata(&current) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound && allow_missing_leaf => {
                return Ok(())
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Err(format!("超级智体目标路径不存在：{}", current.display()));
            }
            Err(error) => {
                return Err(format!(
                    "读取超级智体目标路径失败（{}）：{error}",
                    current.display()
                ));
            }
        };
        if is_link_or_reparse(&metadata) {
            return Err(format!(
                "超级智体目标路径不能使用符号链接或重解析点：{}",
                current.display()
            ));
        }
        if index + 1 < components.len() && !metadata.is_dir() {
            return Err(format!(
                "超级智体目标路径祖先必须是目录：{}",
                current.display()
            ));
        }
        let canonical = fs::canonicalize(&current).map_err(|error| {
            format!(
                "规范化超级智体目标路径失败（{}）：{error}",
                current.display()
            )
        })?;
        if canonical != canonical_workspace && !canonical.starts_with(&canonical_workspace) {
            return Err(format!("超级智体目标路径超出工作区：{}", current.display()));
        }
    }
    Ok(())
}

pub(super) fn is_workspace_alias(path: &Path) -> Result<bool, String> {
    let metadata =
        fs::symlink_metadata(path).map_err(|error| format!("读取超级智体兼容入口失败：{error}"))?;
    Ok(is_link_or_reparse(&metadata))
}

fn copy_legacy_tree_without_overwrite(source: &Path, target: &Path) -> Result<(), String> {
    let metadata =
        fs::symlink_metadata(source).map_err(|error| format!("读取旧超级智体目录失败：{error}"))?;
    if is_link_or_reparse(&metadata) {
        return Err("旧超级智体目录不能包含符号链接或重解析点。".into());
    }
    if metadata.is_dir() {
        if let Ok(target_metadata) = fs::symlink_metadata(target) {
            if is_link_or_reparse(&target_metadata) {
                return Err("超级智体迁移目标不能包含符号链接或重解析点。".into());
            }
            if !target_metadata.is_dir() {
                return Err("超级智体迁移目标必须是目录。".into());
            }
        }
        fs::create_dir_all(target).map_err(|error| format!("创建超级智体迁移目录失败：{error}"))?;
        for entry in
            fs::read_dir(source).map_err(|error| format!("读取旧超级智体目录失败：{error}"))?
        {
            let entry = entry.map_err(|error| format!("读取旧超级智体条目失败：{error}"))?;
            copy_legacy_tree_without_overwrite(&entry.path(), &target.join(entry.file_name()))?;
        }
    } else if metadata.is_file() {
        match fs::symlink_metadata(target) {
            Ok(target_metadata) => {
                if is_link_or_reparse(&target_metadata) {
                    return Err("超级智体迁移目标不能包含符号链接或重解析点。".into());
                }
                return Ok(());
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(format!("读取超级智体迁移目标失败：{error}")),
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("创建超级智体迁移目录失败：{error}"))?;
        }
        fs::copy(source, target).map_err(|error| format!("迁移旧超级智体文件失败：{error}"))?;
    }
    Ok(())
}

fn validate_legacy_tree_without_links(path: &Path) -> Result<(), String> {
    let metadata =
        fs::symlink_metadata(path).map_err(|error| format!("读取旧超级智体目录失败：{error}"))?;
    if is_link_or_reparse(&metadata) {
        return Err(format!(
            "旧超级智体目录不能包含符号链接或重解析点：{}",
            path.display()
        ));
    }
    if metadata.is_dir() {
        for entry in
            fs::read_dir(path).map_err(|error| format!("读取旧超级智体目录失败：{error}"))?
        {
            let entry = entry.map_err(|error| format!("读取旧超级智体条目失败：{error}"))?;
            validate_legacy_tree_without_links(&entry.path())?;
        }
    } else if !metadata.is_file() {
        return Err(format!(
            "旧超级智体目录只能包含普通文件或目录：{}",
            path.display()
        ));
    }
    Ok(())
}

pub(super) fn migrate_legacy_workspace(project: &Path) -> Result<(), String> {
    let canonical_project =
        fs::canonicalize(project).map_err(|error| format!("项目路径不可用：{error}"))?;
    validate_managed_directories(project, &canonical_project, false)?;
    let legacy = project.join(LEGACY_WORKSPACE_DIR);
    match fs::symlink_metadata(&legacy) {
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(format!("读取旧超级智体目录失败：{error}")),
    }
    if is_workspace_alias(&legacy)? {
        return Ok(());
    }
    let current = chaojizhiti_dir(project);
    if !current.exists() {
        validate_legacy_tree_without_links(&legacy)?;
        fs::rename(&legacy, &current)
            .map_err(|error| format!("升级超级智体项目目录失败：{error}"))?;
        return Ok(());
    }
    copy_legacy_tree_without_overwrite(&legacy, &current)?;
    fs::remove_dir_all(&legacy).map_err(|error| format!("清理旧超级智体项目目录失败：{error}"))
}

pub(super) fn ensure_project_layout(project: &Path) -> Result<(), String> {
    let canonical_project =
        fs::canonicalize(project).map_err(|error| format!("项目路径不可用：{error}"))?;
    if !canonical_project.is_dir() {
        return Err("项目路径必须是文件夹。".into());
    }
    validate_managed_directories(project, &canonical_project, false)?;
    migrate_legacy_workspace(project)?;
    let root = chaojizhiti_dir(project);
    validate_managed_directories(project, &canonical_project, false)?;
    for relative in MANAGED_DIRECTORIES {
        validate_managed_directories(project, &canonical_project, false)?;
        fs::create_dir_all(root.join(relative))
            .map_err(|e| format!("创建项目 Agent 目录失败：{e}"))?;
        validate_managed_directories(project, &canonical_project, false)?;
    }
    validate_managed_directories(project, &canonical_project, true)?;
    let ignore = root.join(".gitignore");
    if !validate_managed_file(&ignore)? {
        validate_managed_directories(project, &canonical_project, true)?;
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&ignore)
            .map_err(|e| format!("创建 .chaojizhiti/.gitignore 失败：{e}"))?;
        file.write_all(b"state/sessions/\nstate/uploads/\nstate/runtime-home/\nsecret-env.json\n")
            .map_err(|e| format!("写入 .chaojizhiti/.gitignore 失败：{e}"))?;
    }
    validate_managed_directories(project, &canonical_project, true)?;
    validate_managed_file(&ignore)?;
    Ok(())
}

pub(super) fn read_settings(project: &Path) -> Result<Value, String> {
    let value = read_json(&chaojizhiti_dir(project).join("settings.json"), json!({}))?;
    if !value.is_object() {
        return Err(".chaojizhiti/settings.json 顶层必须是 JSON 对象。".into());
    }
    Ok(value)
}

pub(super) fn save_project_model(project: &Path, model: &str) -> Result<String, String> {
    let model = model.trim();
    if model.is_empty() {
        return Err("文字模型不能为空。".into());
    }
    let mut settings = read_settings(project)?;
    settings["model"] = Value::String(format!("oai/{model}"));
    settings["workspaceVersion"] = Value::Number(2.into());
    settings["permissions"] = Value::String("ask".into());
    settings["askTools"] = json!(["Bash"]);
    settings["bash"] = json!({"sandbox": "workspace"});
    settings["browserEnabled"] = Value::Bool(false);
    settings["teamEnabled"] = Value::Bool(false);
    settings["halEnabled"] = Value::Bool(false);
    write_json(&chaojizhiti_dir(project).join("settings.json"), &settings)?;
    Ok(model.to_string())
}

pub(super) fn selected_project_model(project: &Path, fallback: &str) -> Result<String, String> {
    let settings = read_settings(project)?;
    let stored = settings
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .strip_prefix("oai/")
        .unwrap_or_else(|| {
            settings
                .get("model")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
        });
    Ok(if stored.is_empty() {
        fallback.trim()
    } else {
        stored
    }
    .to_string())
}

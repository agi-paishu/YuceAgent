use serde_json::{json, Value};
use std::{
    collections::BTreeSet,
    fs,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager, State};

use super::{
    global_resources::{ensure_global_workspace, sync_global_resources_from_workspace},
    runtime::AgentRuntimeState,
    support::{
        canonical_import_source, canonical_project, copy_import_file, validate_relative_path,
        validate_segment, write_json, write_text_file,
    },
    types::{
        AgentKmsImportRequest, AgentKmsPageRequest, AgentKmsRemoveRequest, AgentKmsSummary,
        AgentKmsWriteRequest, AgentProjectRequest,
    },
    workspace::{
        chaojizhiti_dir, ensure_project_workspace, read_settings, validate_managed_target,
    },
};

fn sync_private_runtime_resources(
    app: &AppHandle,
    code_project: &Path,
    global: &Path,
) -> Result<(), String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位项目状态目录：{error}"))?;
    let workspace = ensure_project_workspace(&app_data, code_project)?;
    sync_global_resources_from_workspace(global, &workspace.path)
}

pub(super) fn import_kms_file(
    project: &Path,
    source_root: &Path,
    source: &Path,
    pages_target: &Path,
) -> Result<(), String> {
    let file_name = source
        .file_name()
        .ok_or_else(|| "知识库导入文件名无效。".to_string())?;
    let mut output = pages_target.join(file_name);
    output.set_extension("md");
    validate_managed_target(project, &output, true)?;
    copy_import_file(source_root, source, &output, "知识库导入文件")?;
    validate_managed_target(project, &output, false)
}

fn kms_settings_path(project: &Path) -> PathBuf {
    chaojizhiti_dir(project).join("settings.json")
}

fn ensure_managed_directory(project: &Path, path: &Path, label: &str) -> Result<(), String> {
    validate_managed_target(project, path, true)?;
    fs::create_dir_all(path).map_err(|error| format!("创建{label}失败：{error}"))?;
    validate_managed_target(project, path, false)?;
    let metadata =
        fs::symlink_metadata(path).map_err(|error| format!("读取{label}失败：{error}"))?;
    if !metadata.is_dir() {
        return Err(format!("{label}必须是目录。"));
    }
    Ok(())
}

fn write_managed_file(
    project: &Path,
    path: &Path,
    content: &str,
    label: &str,
    overwrite: bool,
) -> Result<(), String> {
    validate_managed_target(project, path, true)?;
    match fs::symlink_metadata(path) {
        Ok(metadata) => {
            if !metadata.is_file() {
                return Err(format!("{label}必须是文件。"));
            }
            if !overwrite {
                return Ok(());
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            let parent = path.parent().ok_or_else(|| format!("{label}路径无效。"))?;
            validate_managed_target(project, parent, false)?;
        }
        Err(error) => return Err(format!("读取{label}失败：{error}")),
    }
    write_text_file(path, content).map_err(|error| format!("写入{label}失败：{error}"))?;
    validate_managed_target(project, path, false)
}

pub(super) fn kms_active_names(project: &Path) -> Result<BTreeSet<String>, String> {
    let settings_path = kms_settings_path(project);
    validate_managed_target(project, &settings_path, true)?;
    let settings = read_settings(project)?;
    validate_managed_target(project, &settings_path, true)?;
    Ok(settings
        .get("kms")
        .and_then(|value| value.get("active"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(ToOwned::to_owned)
        .collect())
}

pub(super) fn set_kms_active(project: &Path, name: &str, active: bool) -> Result<(), String> {
    let name = validate_segment(name, "知识库")?;
    let settings_path = kms_settings_path(project);
    validate_managed_target(project, &settings_path, true)?;
    let mut settings = read_settings(project)?;
    let mut names = kms_active_names(project)?;
    if active {
        names.insert(name.clone());
    } else {
        names.remove(&name);
    }
    if !settings.get("kms").map(Value::is_object).unwrap_or(false) {
        settings["kms"] = json!({});
    }
    settings["kms"]["active"] = json!(names);
    validate_managed_target(project, &settings_path, true)?;
    write_json(&settings_path, &settings)?;
    validate_managed_target(project, &settings_path, false)
}

fn collect_markdown_pages(
    project: &Path,
    root: &Path,
    current: &Path,
    output: &mut Vec<String>,
) -> Result<(), String> {
    validate_managed_target(project, root, false)?;
    validate_managed_target(project, current, false)?;
    for entry in fs::read_dir(current).map_err(|e| format!("读取知识库失败：{e}"))? {
        let entry = entry.map_err(|e| format!("读取知识库条目失败：{e}"))?;
        let path = entry.path();
        let metadata =
            fs::symlink_metadata(&path).map_err(|error| format!("读取知识库条目失败：{error}"))?;
        validate_managed_target(project, &path, false)?;
        if metadata.file_type().is_symlink() {
            return Err(format!("知识库不能包含符号链接：{}", path.display()));
        }
        if metadata.is_dir() {
            collect_markdown_pages(project, root, &path, output)?;
        } else if metadata.is_file()
            && path
                .extension()
                .and_then(|value| value.to_str())
                .map(|value| value.eq_ignore_ascii_case("md"))
                .unwrap_or(false)
        {
            if let Ok(relative) = path.strip_prefix(root) {
                output.push(relative.to_string_lossy().replace('\\', "/"));
            }
        }
    }
    validate_managed_target(project, current, false)
}

pub(super) fn ensure_kms_layout(project: &Path, name: &str) -> Result<PathBuf, String> {
    let name = validate_segment(name, "知识库")?;
    let root = chaojizhiti_dir(project).join("state/kms").join(&name);
    ensure_managed_directory(project, &root, "知识库目录")?;
    ensure_managed_directory(project, &root.join("pages"), "知识库页面目录")?;
    ensure_managed_directory(project, &root.join("sources"), "知识库来源目录")?;
    let index = root.join("index.md");
    write_managed_file(
        project,
        &index,
        &format!("# {name}\n\nKnowledge base index.\n"),
        "知识库索引",
        false,
    )?;
    let log = root.join("log.md");
    write_managed_file(project, &log, "# Change log\n", "知识库日志", false)?;
    validate_managed_target(project, &root, false)?;
    Ok(root)
}

pub(super) fn rebuild_kms_index(project: &Path, root: &Path, name: &str) -> Result<(), String> {
    let name = validate_segment(name, "知识库")?;
    validate_managed_target(project, root, false)?;
    let pages_root = root.join("pages");
    let mut pages = Vec::new();
    collect_markdown_pages(project, &pages_root, &pages_root, &mut pages)?;
    pages.sort();
    let mut index = format!("# {name}\n\nKnowledge base index.\n\n");
    for page in pages {
        let label = page.strip_suffix(".md").unwrap_or(&page);
        index.push_str(&format!("- [{label}](pages/{page})\n"));
    }
    write_managed_file(project, &root.join("index.md"), &index, "知识库索引", true)
}

pub async fn kms_list(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentProjectRequest,
) -> Result<Vec<AgentKmsSummary>, String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    let active = kms_active_names(&global)?;
    let root = chaojizhiti_dir(&global).join("state/kms");
    validate_managed_target(&global, &root, false)?;
    let mut result = Vec::new();
    for entry in fs::read_dir(&root).map_err(|e| format!("读取知识库目录失败：{e}"))? {
        let entry = entry.map_err(|e| format!("读取知识库失败：{e}"))?;
        let entry_path = entry.path();
        let metadata = fs::symlink_metadata(&entry_path)
            .map_err(|error| format!("读取知识库失败：{error}"))?;
        validate_managed_target(&global, &entry_path, false)?;
        if !metadata.is_dir() {
            continue;
        }
        let name = validate_segment(&entry.file_name().to_string_lossy(), "知识库")?;
        let root = ensure_kms_layout(&global, &name)?;
        let pages_root = root.join("pages");
        let mut pages = Vec::new();
        collect_markdown_pages(&global, &pages_root, &pages_root, &mut pages)?;
        pages.sort();
        result.push(AgentKmsSummary {
            active: active.contains(&name),
            name,
            pages,
        });
    }
    validate_managed_target(&global, &root, false)?;
    result.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(result)
}

pub(super) fn kms_page_path(
    project: &Path,
    knowledge_base: &str,
    page: &str,
) -> Result<PathBuf, String> {
    let knowledge_base = validate_segment(knowledge_base, "知识库")?;
    let mut relative = validate_relative_path(page, "知识库页面")?;
    if relative.extension().is_none() {
        relative.set_extension("md");
    }
    if !relative
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.eq_ignore_ascii_case("md"))
        .unwrap_or(false)
    {
        return Err("知识库页面必须是 Markdown 文件。".into());
    }
    let path = chaojizhiti_dir(project)
        .join("state/kms")
        .join(knowledge_base)
        .join("pages")
        .join(relative);
    validate_managed_target(project, &path, true)?;
    Ok(path)
}

pub async fn kms_read(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentKmsPageRequest,
) -> Result<String, String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    let path = kms_page_path(&global, &request.knowledge_base, &request.page)?;
    let content = fs::read_to_string(&path).map_err(|e| format!("读取知识库页面失败：{e}"))?;
    validate_managed_target(&global, &path, false)?;
    Ok(content)
}

pub async fn kms_write(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentKmsWriteRequest,
) -> Result<(), String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    let knowledge_base = validate_segment(&request.knowledge_base, "知识库")?;
    let root = ensure_kms_layout(&global, &knowledge_base)?;
    let path = kms_page_path(&global, &knowledge_base, &request.page)?;
    if let Some(parent) = path.parent() {
        ensure_managed_directory(&global, parent, "知识库目录")?;
    }
    write_managed_file(&global, &path, &request.content, "知识库页面", true)?;
    rebuild_kms_index(&global, &root, &knowledge_base)?;
    set_kms_active(&global, &knowledge_base, request.active)?;
    sync_private_runtime_resources(&app, &project, &global)
}

pub async fn kms_remove(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentKmsRemoveRequest,
) -> Result<(), String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    let knowledge_base = validate_segment(&request.knowledge_base, "知识库")?;
    if let Some(page) = request.page {
        let path = kms_page_path(&global, &knowledge_base, &page)?;
        match fs::symlink_metadata(&path) {
            Ok(metadata) => {
                validate_managed_target(&global, &path, false)?;
                if !metadata.is_file() {
                    return Err("知识库页面必须是文件。".into());
                }
                fs::remove_file(&path).map_err(|e| format!("删除知识库页面失败：{e}"))?;
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(format!("读取知识库页面失败：{error}")),
        }
        let root = chaojizhiti_dir(&global)
            .join("state/kms")
            .join(&knowledge_base);
        validate_managed_target(&global, &path, true)?;
        if let Some(parent) = path.parent() {
            validate_managed_target(&global, parent, false)?;
        }
        match fs::symlink_metadata(&root) {
            Ok(metadata) => {
                validate_managed_target(&global, &root, false)?;
                if !metadata.is_dir() {
                    return Err("知识库路径必须是目录。".into());
                }
                rebuild_kms_index(&global, &root, &knowledge_base)?;
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(format!("读取知识库失败：{error}")),
        }
    } else {
        let path = chaojizhiti_dir(&global)
            .join("state/kms")
            .join(&knowledge_base);
        validate_managed_target(&global, &path, true)?;
        match fs::symlink_metadata(&path) {
            Ok(metadata) => {
                validate_managed_target(&global, &path, false)?;
                if !metadata.is_dir() {
                    return Err("知识库路径必须是目录。".into());
                }
                fs::remove_dir_all(&path).map_err(|e| format!("删除知识库失败：{e}"))?;
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(format!("读取知识库失败：{error}")),
        }
        validate_managed_target(&global, &path, true)?;
        validate_managed_target(&global, &chaojizhiti_dir(&global).join("state/kms"), false)?;
        set_kms_active(&global, &knowledge_base, false)?;
    }
    sync_private_runtime_resources(&app, &project, &global)
}

pub async fn kms_import(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentKmsImportRequest,
) -> Result<AgentKmsSummary, String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    let name = validate_segment(&request.knowledge_base, "知识库")?;
    let source = canonical_import_source(&request.source_path, "知识库导入源")?;
    let target = ensure_kms_layout(&global, &name)?;
    let pages_target = target.join("pages");
    validate_managed_target(&global, &pages_target, false)?;
    if source.is_dir() {
        for entry in fs::read_dir(&source).map_err(|e| format!("读取导入目录失败：{e}"))? {
            let entry = entry.map_err(|e| format!("读取导入条目失败：{e}"))?;
            if entry
                .path()
                .extension()
                .and_then(|value| value.to_str())
                .map(|value| matches!(value.to_ascii_lowercase().as_str(), "md" | "txt"))
                .unwrap_or(false)
            {
                import_kms_file(&global, &source, &entry.path(), &pages_target)?;
            }
        }
    } else {
        let extension = source
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if !matches!(extension.as_str(), "md" | "txt") {
            return Err("知识库只支持导入 Markdown 或文本文件。".into());
        }
        let source_root = source
            .parent()
            .ok_or_else(|| "知识库导入源缺少父目录。".to_string())?;
        import_kms_file(&global, source_root, &source, &pages_target)?;
    }
    validate_managed_target(&global, &pages_target, false)?;
    rebuild_kms_index(&global, &target, &name)?;
    set_kms_active(&global, &name, request.active)?;
    let mut pages = Vec::new();
    collect_markdown_pages(&global, &pages_target, &pages_target, &mut pages)?;
    pages.sort();
    sync_private_runtime_resources(&app, &project, &global)?;
    Ok(AgentKmsSummary {
        name,
        active: request.active,
        pages,
    })
}

use serde_json::Value;
use std::{
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Component, Path, PathBuf},
};
use uuid::Uuid;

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

pub(super) fn checked_metadata(path: &Path, label: &str) -> Result<Option<fs::Metadata>, String> {
    match fs::symlink_metadata(path) {
        Ok(metadata) => {
            if is_link_or_reparse(&metadata) {
                return Err(format!(
                    "{label}不能是符号链接或重解析点：{}",
                    path.display()
                ));
            }
            Ok(Some(metadata))
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("读取{label}失败（{}）：{error}", path.display())),
    }
}

fn cleanup_temporary_file(path: &Path) {
    // Never recurse here: if an attacker swaps the temporary leaf for a link or
    // directory, remove_file can only remove the leaf and cannot traverse it.
    let _ = fs::remove_file(path);
}

pub(super) fn canonical_project(raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("请选择项目文件夹。".into());
    }
    let path = fs::canonicalize(trimmed).map_err(|e| format!("项目路径不可用：{e}"))?;
    if !path.is_dir() {
        return Err("项目路径必须是文件夹。".into());
    }
    Ok(path)
}

pub(super) fn user_visible_path_text(path: &str) -> String {
    if let Some(rest) = path.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = path.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        path.to_string()
    }
}

pub(super) fn user_visible_path(path: &Path) -> String {
    user_visible_path_text(&path.to_string_lossy())
}

pub(super) fn validate_segment(value: &str, label: &str) -> Result<String, String> {
    let value = value.trim();
    if value.is_empty() || value == "." || value == ".." || value.len() > 100 {
        return Err(format!("{label}名称无效。"));
    }
    if value.chars().any(|c| {
        c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
    }) {
        return Err(format!("{label}名称包含非法字符。"));
    }
    Ok(value.to_string())
}

pub(super) fn validate_relative_path(value: &str, label: &str) -> Result<PathBuf, String> {
    let path = Path::new(value.trim());
    if path.as_os_str().is_empty() || path.is_absolute() {
        return Err(format!("{label}必须是项目内相对路径。"));
    }
    for component in path.components() {
        let Component::Normal(segment) = component else {
            return Err(format!("{label}包含非法路径片段。"));
        };
        let Some(segment) = segment.to_str() else {
            return Err(format!("{label}包含非法路径片段。"));
        };
        if segment.chars().any(|character| {
            character.is_control()
                || matches!(
                    character,
                    '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'
                )
        }) {
            return Err(format!("{label}包含非法路径片段。"));
        }
    }
    Ok(path.to_path_buf())
}

pub(super) fn safe_filename(name: &str) -> String {
    let base = Path::new(name)
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("attachment.bin");
    let clean: String = base
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .collect();
    if clean.trim().is_empty() {
        "attachment.bin".into()
    } else {
        clean
    }
}

pub(super) fn read_json(path: &Path, fallback: Value) -> Result<Value, String> {
    let Some(metadata) = checked_metadata(path, "JSON 配置")? else {
        return Ok(fallback);
    };
    if !metadata.is_file() {
        return Err(format!("JSON 配置必须是普通文件：{}", path.display()));
    }
    let raw = read_text_file(path)?;
    serde_json::from_str(&raw).map_err(|e| format!("{} 不是有效 JSON：{e}", path.display()))
}

pub(super) fn read_text_file(path: &Path) -> Result<String, String> {
    let metadata = checked_metadata(path, "文本文件")?
        .ok_or_else(|| format!("文本文件不存在：{}", path.display()))?;
    if !metadata.is_file() {
        return Err(format!("文本文件必须是普通文件：{}", path.display()));
    }
    fs::read_to_string(path).map_err(|error| format!("读取 {} 失败：{error}", path.display()))
}

pub(super) fn canonical_import_source(raw: &str, label: &str) -> Result<PathBuf, String> {
    let path = Path::new(raw.trim());
    if path.as_os_str().is_empty() {
        return Err(format!("{label}不能为空。"));
    }
    let metadata = checked_metadata(path, label)?
        .ok_or_else(|| format!("{label}不存在：{}", path.display()))?;
    if !metadata.is_file() && !metadata.is_dir() {
        return Err(format!("{label}必须是普通文件或目录：{}", path.display()));
    }
    fs::canonicalize(path).map_err(|error| format!("{label}不可用：{error}"))
}

pub(super) fn copy_import_file(
    source_root: &Path,
    source: &Path,
    target: &Path,
    label: &str,
) -> Result<(), String> {
    let root =
        fs::canonicalize(source_root).map_err(|error| format!("{label}根目录不可用：{error}"))?;
    let root_metadata = checked_metadata(&root, label)?
        .ok_or_else(|| format!("{label}根目录不存在：{}", root.display()))?;
    if !root_metadata.is_dir() {
        return Err(format!("{label}根目录必须是目录：{}", root.display()));
    }

    let metadata = checked_metadata(source, label)?
        .ok_or_else(|| format!("{label}不存在：{}", source.display()))?;
    if !metadata.is_file() {
        return Err(format!("{label}必须是普通文件：{}", source.display()));
    }
    let canonical = fs::canonicalize(source).map_err(|error| format!("{label}不可用：{error}"))?;
    if !canonical.starts_with(&root) {
        return Err(format!("{label}不能位于导入目录之外：{}", source.display()));
    }

    let parent = target
        .parent()
        .ok_or_else(|| format!("{label}目标缺少父目录：{}", target.display()))?;
    fs::create_dir_all(parent).map_err(|error| format!("创建{label}目标目录失败：{error}"))?;
    if let Some(metadata) = checked_metadata(target, &format!("{label}目标"))? {
        if !metadata.is_file() {
            return Err(format!("{label}目标必须是普通文件：{}", target.display()));
        }
    }
    let file_name = target
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| format!("{label}目标文件名无效：{}", target.display()))?;
    let temp = parent.join(format!(".{file_name}.{}.tmp", Uuid::new_v4()));

    let copy_result = (|| -> Result<(), String> {
        let mut input =
            fs::File::open(&canonical).map_err(|error| format!("打开{label}失败：{error}"))?;
        let mut output = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|error| format!("创建{label}临时文件失败：{error}"))?;
        io::copy(&mut input, &mut output).map_err(|error| format!("复制{label}失败：{error}"))?;
        output
            .flush()
            .map_err(|error| format!("刷新{label}临时文件失败：{error}"))
    })();
    if let Err(error) = copy_result {
        cleanup_temporary_file(&temp);
        return Err(error);
    }
    match checked_metadata(&temp, &format!("{label}临时文件")) {
        Ok(Some(metadata)) if metadata.is_file() => {}
        Ok(_) => {
            cleanup_temporary_file(&temp);
            return Err(format!("{label}临时文件必须是普通文件：{}", temp.display()));
        }
        Err(error) => {
            cleanup_temporary_file(&temp);
            return Err(error);
        }
    }
    if let Err(error) = checked_metadata(target, &format!("{label}目标")) {
        cleanup_temporary_file(&temp);
        return Err(error);
    }
    if let Err(error) = fs::rename(&temp, target) {
        cleanup_temporary_file(&temp);
        return Err(format!("保存{label}失败：{error}"));
    }
    Ok(())
}

pub(super) fn write_text_file(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目录失败：{e}"))?;
    }
    if let Some(metadata) = checked_metadata(path, "文本文件目标")? {
        if !metadata.is_file() {
            return Err(format!("文本文件目标必须是普通文件：{}", path.display()));
        }
    }
    let parent = path
        .parent()
        .ok_or_else(|| format!("文本文件目标缺少父目录：{}", path.display()))?;
    let file_name = path
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| format!("文本文件名无效：{}", path.display()))?;
    let temp = parent.join(format!(".{file_name}.{}.tmp", Uuid::new_v4()));

    if checked_metadata(&temp, "文本临时文件")?.is_some() {
        return Err(format!("文本临时文件已存在：{}", temp.display()));
    }

    let write_result = (|| -> Result<(), String> {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|error| format!("创建临时文本文件失败：{error}"))?;
        file.write_all(content.as_bytes())
            .map_err(|error| format!("写入临时文本文件失败：{error}"))?;
        file.flush()
            .map_err(|error| format!("刷新临时文本文件失败：{error}"))
    })();
    if let Err(error) = write_result {
        cleanup_temporary_file(&temp);
        return Err(error);
    }

    match checked_metadata(&temp, "文本临时文件") {
        Ok(Some(metadata)) if metadata.is_file() => {}
        Ok(_) => {
            cleanup_temporary_file(&temp);
            return Err(format!("文本临时文件不是普通文件：{}", temp.display()));
        }
        Err(error) => {
            cleanup_temporary_file(&temp);
            return Err(error);
        }
    }
    if let Err(error) = checked_metadata(path, "文本文件目标") {
        cleanup_temporary_file(&temp);
        return Err(error);
    }
    if let Err(error) = fs::rename(&temp, path) {
        cleanup_temporary_file(&temp);
        return Err(format!("保存 {} 失败：{error}", path.display()));
    }
    Ok(())
}

pub(super) fn write_json(path: &Path, value: &Value) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(value).map_err(|e| format!("序列化 JSON 失败：{e}"))?;
    write_text_file(path, &format!("{raw}\n"))
}

pub(super) fn copy_tree(source: &Path, target: &Path) -> Result<(), String> {
    let metadata = checked_metadata(source, "导入源")?
        .ok_or_else(|| format!("导入源不存在：{}", source.display()))?;
    let target_metadata = checked_metadata(target, "导入目标")?;
    if metadata.is_dir() {
        if let Some(target_metadata) = target_metadata {
            if !target_metadata.is_dir() {
                return Err(format!("导入目标必须是目录：{}", target.display()));
            }
        } else {
            fs::create_dir_all(target).map_err(|e| format!("创建导入目录失败：{e}"))?;
        }
        for entry in fs::read_dir(source).map_err(|e| format!("读取导入目录失败：{e}"))? {
            let entry = entry.map_err(|e| format!("读取导入条目失败：{e}"))?;
            copy_tree(&entry.path(), &target.join(entry.file_name()))?;
        }
    } else if metadata.is_file() {
        if let Some(target_metadata) = target_metadata {
            if !target_metadata.is_file() {
                return Err(format!("导入目标必须是文件：{}", target.display()));
            }
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建导入目录失败：{e}"))?;
        }
        fs::copy(source, target).map_err(|e| format!("复制导入文件失败：{e}"))?;
    } else {
        return Err(format!("导入源必须是文件或目录：{}", source.display()));
    }
    Ok(())
}

pub(super) fn copy_if_exists(source: &Path, target: &Path) -> Result<(), String> {
    checked_metadata(target, "迁移目标")?;
    let Some(metadata) = checked_metadata(source, "迁移源")? else {
        return Ok(());
    };
    if metadata.is_dir() {
        copy_tree(source, target)
    } else if metadata.is_file() {
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|error| format!("创建迁移目录失败：{error}"))?;
        }
        fs::copy(source, target).map_err(|error| format!("迁移全局 Agent 数据失败：{error}"))?;
        Ok(())
    } else {
        Err(format!("迁移源必须是文件或目录：{}", source.display()))
    }
}

pub(super) fn replace_directory(source: &Path, target: &Path) -> Result<(), String> {
    let source_metadata = checked_metadata(source, "Agent 全局源目录")?;
    if let Some(source_metadata) = source_metadata.as_ref() {
        if !source_metadata.is_dir() {
            return Err(format!("Agent 全局源必须是目录：{}", source.display()));
        }
    }
    if let Some(target_metadata) = checked_metadata(target, "Agent 全局目标目录")? {
        if !target_metadata.is_dir() {
            return Err(format!("Agent 全局目标必须是目录：{}", target.display()));
        }
        fs::remove_dir_all(target).map_err(|error| format!("刷新 Agent 全局目录失败：{error}"))?;
    }
    fs::create_dir_all(target).map_err(|error| format!("创建 Agent 全局目录失败：{error}"))?;
    if source_metadata.is_some() {
        copy_tree(source, target)?;
    }
    Ok(())
}

pub(super) fn normalize_endpoint(endpoint: &str) -> Result<String, String> {
    let mut value = endpoint.trim().trim_end_matches('/').to_string();
    if value.is_empty() {
        return Err("API 端点不能为空。".into());
    }
    for suffix in ["/chat/completions", "/v1/chat/completions"] {
        if value.ends_with(suffix) {
            value.truncate(value.len() - "/chat/completions".len());
            break;
        }
    }
    if !value.starts_with("http://") && !value.starts_with("https://") {
        return Err("API 端点必须以 http:// 或 https:// 开头。".into());
    }
    let mut parsed = reqwest::Url::parse(value.trim_end_matches('/'))
        .map_err(|error| format!("API 端点格式无效：{error}"))?;
    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    let is_chaojizhiti = host == "chaojizhiti.com" || host.ends_with(".chaojizhiti.com");
    if is_chaojizhiti && matches!(parsed.path(), "" | "/") {
        parsed.set_path("/v1");
    }
    Ok(parsed.as_str().trim_end_matches('/').to_string())
}

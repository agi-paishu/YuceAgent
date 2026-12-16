use anyhow::{Context, Result};
use std::{
    fs,
    path::{Path, PathBuf},
};

use crate::job_types::{
    BatchFolderImageItem, BatchStyleFolderItem, MoveFailedStyleFoldersResponse,
    ScanBatchProductFolderResponse,
};

fn is_supported_image_path(path: &Path) -> bool {
    path.extension()
        .and_then(|value| value.to_str())
        .map(|ext| {
            matches!(
                ext.to_ascii_lowercase().as_str(),
                "jpg" | "jpeg" | "png" | "webp" | "bmp" | "gif"
            )
        })
        .unwrap_or(false)
}

fn collect_images_direct(dir: &Path) -> Result<Vec<PathBuf>> {
    let mut images = Vec::<PathBuf>::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_file() && is_supported_image_path(&path) {
            images.push(path);
        }
    }
    images.sort();
    Ok(images)
}

fn batch_folder_image_item(
    root: &Path,
    style_name: &str,
    image_path: &Path,
) -> BatchFolderImageItem {
    let file_name = image_path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("image")
        .to_string();
    let relative_path = image_path
        .strip_prefix(root)
        .ok()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| format!("{}\\{}", style_name, file_name));
    BatchFolderImageItem {
        style_name: style_name.to_string(),
        file_name,
        file_path: image_path.to_string_lossy().to_string(),
        relative_path,
    }
}

fn read_batch_param_file(style_path: &Path) -> Result<(Option<String>, Option<String>)> {
    let param_path = style_path.join("参数.txt");
    if !param_path.is_file() {
        return Ok((None, None));
    }
    let content = fs::read_to_string(&param_path)
        .with_context(|| format!("参数.txt 读取失败: {}", param_path.to_string_lossy()))?;
    let normalized = content.trim_start_matches('\u{feff}').trim().to_string();
    Ok((
        if normalized.is_empty() {
            None
        } else {
            Some(normalized)
        },
        Some(param_path.to_string_lossy().to_string()),
    ))
}

pub async fn scan_batch_product_folder(
    root_path: String,
) -> Result<ScanBatchProductFolderResponse, String> {
    let root = PathBuf::from(&root_path);
    if !root.is_dir() {
        return Err("请选择有效的产品图父文件夹".into());
    }

    let mut images = Vec::<BatchFolderImageItem>::new();
    let mut styles = Vec::<BatchStyleFolderItem>::new();
    let mut style_dir_count = 0usize;
    let entries = fs::read_dir(&root).map_err(|err| err.to_string())?;
    for entry in entries {
        let entry = entry.map_err(|err| err.to_string())?;
        let style_path = entry.path();
        if !style_path.is_dir() {
            continue;
        }
        let style_name = style_path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("未命名款式")
            .to_string();
        if style_name == "11失败的款式" {
            continue;
        }
        style_dir_count += 1;

        let product_images = collect_images_direct(&style_path)
            .map_err(|err| format!("读取款式产品图失败: {}: {}", style_name, err))?
            .iter()
            .map(|path| batch_folder_image_item(&root, &style_name, path))
            .collect::<Vec<_>>();
        if product_images.is_empty() {
            continue;
        }

        let reference_dir = style_path.join("参考");
        let reference_images = if reference_dir.is_dir() {
            collect_images_direct(&reference_dir)
                .map_err(|err| format!("读取款式参考图失败: {}: {}", style_name, err))?
                .iter()
                .map(|path| batch_folder_image_item(&root, &style_name, path))
                .collect::<Vec<_>>()
        } else {
            Vec::new()
        };
        let (param_text, param_file_path) =
            read_batch_param_file(&style_path).map_err(|err| err.to_string())?;

        images.extend(product_images.iter().cloned());
        styles.push(BatchStyleFolderItem {
            style_name,
            folder_path: style_path.to_string_lossy().to_string(),
            product_images,
            reference_images,
            param_text,
            param_file_path,
        });
    }

    images.sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
    styles.sort_by(|a, b| a.style_name.cmp(&b.style_name));
    if style_dir_count == 0 {
        return Err("文件夹下缺少款式文件夹，请选择包含一级款式子文件夹的主目录。".into());
    }
    if styles.is_empty() {
        return Err("文件夹下缺少包含产品图的款式文件夹。".into());
    }
    let style_count = styles.len();

    Ok(ScanBatchProductFolderResponse {
        root_path,
        style_count,
        image_count: images.len(),
        images,
        styles,
    })
}

fn unique_failed_style_dest(failed_root: &Path, style_name: &str) -> PathBuf {
    let safe_name = super::sanitize_filename(style_name);
    let mut candidate = failed_root.join(&safe_name);
    let mut suffix = 1usize;
    while candidate.exists() {
        candidate = failed_root.join(format!("{}-{}", safe_name, suffix));
        suffix += 1;
    }
    candidate
}

fn move_source_folder_to_bucket(
    source_folder_path: &Path,
    style_name: &str,
    bucket_name: &str,
) -> Result<PathBuf> {
    if !source_folder_path.is_dir() {
        anyhow::bail!(
            "source style folder not found: {}",
            source_folder_path.display()
        );
    }
    let parent = source_folder_path
        .parent()
        .context("source style folder has no parent")?;
    let failed_root = parent.join(bucket_name);
    fs::create_dir_all(&failed_root)?;
    let dest = unique_failed_style_dest(&failed_root, style_name);
    fs::rename(source_folder_path, &dest)?;
    Ok(dest)
}

pub async fn move_failed_style_folders(
    source_folder_paths: Vec<String>,
) -> Result<MoveFailedStyleFoldersResponse, String> {
    let mut moved_paths = Vec::new();
    let mut moved_source_folder_paths = Vec::new();
    for source_folder_path in source_folder_paths {
        let path = PathBuf::from(source_folder_path.trim());
        if !path.is_dir() {
            continue;
        }
        let source_path = path.to_string_lossy().to_string();
        let style_name = path
            .file_name()
            .and_then(|value| value.to_str())
            .filter(|value| !value.trim().is_empty())
            .unwrap_or("未命名款式")
            .to_string();
        let dest = move_source_folder_to_bucket(&path, &style_name, "11失败的款式")
            .map_err(|err| err.to_string())?;
        moved_source_folder_paths.push(source_path);
        moved_paths.push(dest.to_string_lossy().to_string());
    }

    Ok(MoveFailedStyleFoldersResponse {
        moved_count: moved_paths.len(),
        moved_source_folder_paths,
        moved_paths,
    })
}

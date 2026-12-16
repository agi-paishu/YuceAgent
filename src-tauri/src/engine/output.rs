use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    process::Command,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

use crate::job_types::GeneratedImageSummary;

const USER_SETTINGS_FILE_NAME: &str = "user-settings.json";

pub fn default_user_output_root(app: &AppHandle) -> Result<PathBuf> {
    let root = app
        .path()
        .picture_dir()
        .or_else(|_| app.path().app_data_dir())
        .context("unable to resolve user output directory")?
        .join("语策Agent输出");
    fs::create_dir_all(&root)?;
    Ok(root)
}

#[derive(Default, Deserialize, Serialize)]
struct UserSettings {
    save_path: Option<String>,
}

fn user_settings_path(app: &AppHandle) -> Result<PathBuf> {
    let dir = app
        .path()
        .app_config_dir()
        .or_else(|_| app.path().app_data_dir())
        .context("unable to resolve app config directory")?;
    fs::create_dir_all(&dir)?;
    Ok(dir.join(USER_SETTINGS_FILE_NAME))
}

fn read_user_settings(app: &AppHandle) -> Result<UserSettings> {
    let path = user_settings_path(app)?;
    if !path.is_file() {
        return Ok(UserSettings::default());
    }
    let bytes = fs::read(path)?;
    Ok(serde_json::from_slice::<UserSettings>(&bytes).unwrap_or_default())
}

fn write_user_settings(app: &AppHandle, settings: &UserSettings) -> Result<()> {
    let path = user_settings_path(app)?;
    let temp_path = path.with_extension("json.tmp");
    fs::write(&temp_path, serde_json::to_vec_pretty(settings)?)?;
    fs::rename(temp_path, path)?;
    Ok(())
}

pub fn get_persisted_save_path(app: AppHandle) -> Result<Option<String>, String> {
    read_user_settings(&app)
        .map(|settings| settings.save_path.filter(|path| !path.trim().is_empty()))
        .map_err(|err| err.to_string())
}

pub fn set_persisted_save_path(app: AppHandle, save_path: String) -> Result<(), String> {
    let normalized = save_path.trim().to_string();
    let mut settings = read_user_settings(&app).map_err(|err| err.to_string())?;
    settings.save_path = if normalized.is_empty() {
        None
    } else {
        Some(normalized)
    };
    write_user_settings(&app, &settings).map_err(|err| err.to_string())
}

pub(crate) fn default_output_dir(app: &AppHandle, batch_id: &str) -> Result<PathBuf> {
    let root = default_user_output_root(app)?.join("batches");
    fs::create_dir_all(&root)?;
    Ok(root.join(batch_id))
}

pub fn get_default_output_dir(app: AppHandle) -> Result<String, String> {
    default_user_output_root(&app)
        .map(|path| path.to_string_lossy().to_string())
        .map_err(|err| err.to_string())
}

fn is_supported_output_image(path: &Path) -> bool {
    path.extension()
        .and_then(|value| value.to_str())
        .map(|extension| {
            matches!(
                extension.to_ascii_lowercase().as_str(),
                "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp"
            )
        })
        .unwrap_or(false)
}

fn image_mime_type_from_path(path: &Path) -> String {
    match path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        _ => "image/png",
    }
    .to_string()
}

fn collect_recent_output_images(
    dir: &Path,
    depth: usize,
    candidates: &mut Vec<(PathBuf, SystemTime)>,
) -> Result<()> {
    if depth == 0 || !dir.is_dir() {
        return Ok(());
    }

    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_dir() {
            let _ = collect_recent_output_images(&path, depth - 1, candidates);
            continue;
        }

        if path.is_file() && is_supported_output_image(&path) {
            let modified = entry
                .metadata()
                .and_then(|metadata| metadata.modified())
                .unwrap_or(UNIX_EPOCH);
            candidates.push((path, modified));
        }
    }

    Ok(())
}

pub fn list_recent_output_images(
    app: AppHandle,
    output_dir: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<GeneratedImageSummary>, String> {
    let limit = limit.unwrap_or(80).clamp(1, 200);
    let mut roots = Vec::<PathBuf>::new();
    if let Some(dir) = output_dir.filter(|value| !value.trim().is_empty()) {
        roots.push(PathBuf::from(dir.trim()));
    } else if let Ok(default_root) = default_user_output_root(&app) {
        roots.push(default_root);
    }

    let mut seen_roots = HashSet::<String>::new();
    roots.retain(|root| seen_roots.insert(root.to_string_lossy().to_string()));

    let mut candidates = Vec::<(PathBuf, SystemTime)>::new();
    for root in roots {
        let _ = collect_recent_output_images(&root, 6, &mut candidates);
    }

    candidates.sort_by(|left, right| right.1.cmp(&left.1));
    let mut seen_paths = HashSet::<String>::new();
    let mut results = Vec::<GeneratedImageSummary>::new();

    for (path, _) in candidates {
        let file_path = path.to_string_lossy().to_string();
        if !seen_paths.insert(file_path.clone()) {
            continue;
        }

        let file_name = path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("")
            .to_string();
        let folder_name = path
            .parent()
            .and_then(|value| value.file_name())
            .and_then(|value| value.to_str())
            .unwrap_or("")
            .to_string();
        results.push(GeneratedImageSummary {
            item_id: format!("recent-{}", results.len() + 1),
            style_name: None,
            file_path,
            file_name,
            folder_name,
            mime_type: image_mime_type_from_path(&path),
            duration_ms: 0,
        });

        if results.len() >= limit {
            break;
        }
    }

    Ok(results)
}

pub fn open_folder_in_explorer(path: String) -> Result<(), String> {
    let folder = PathBuf::from(path.trim());
    if folder.as_os_str().is_empty() {
        return Err("保存目录为空".into());
    }
    fs::create_dir_all(&folder).map_err(|err| err.to_string())?;

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(folder)
            .spawn()
            .map_err(|err| err.to_string())?;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(folder)
            .spawn()
            .map_err(|err| err.to_string())?;
        return Ok(());
    }

    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(folder)
            .spawn()
            .map_err(|err| err.to_string())?;
        return Ok(());
    }

    #[allow(unreachable_code)]
    Err("当前平台不支持打开文件夹".into())
}

use anyhow::{Context, Result};
use filetime::{set_file_mtime, FileTime};
use image::{codecs::jpeg::JpegEncoder, imageops::FilterType, DynamicImage, GenericImageView};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    thread,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager};

use crate::job_types::{
    CheckLocalFilesExistRequest, CleanupSmartTemplateReferenceAssetsRequest,
    CopySmartTemplateReferenceSchemeAssetsRequest, CopySmartTemplateReferenceSchemeAssetsResponse,
    GeneratedImageSummary, ImportGeneratedImageRequest, LocalFileExistence,
    PrepareBatchImagesRequest, PrepareBatchImagesResponse, PreparedBatchImageItem,
    SavePreviewImageRequest, SaveSmartTemplateReferenceAssetRequest,
    SaveSmartTemplateReferenceAssetResponse, SmartTemplateReferenceAssetCopy, StageUploadRequest,
    StageUploadResponse, StagedUploadItem,
};

const UPLOAD_FAST_PATH_BYTES: usize = 4 * 1024 * 1024;
const MAX_MODEL_INPUT_EDGE: u32 = 2048;
const MIN_UPLOAD_INPUT_EDGE: u32 = 1024;
const UPLOAD_JPEG_QUALITIES: [u8; 3] = [76, 64, 52];
const SMART_REFERENCE_JPEG_QUALITY: u8 = 82;
const DEFAULT_BATCH_PREPARED_CACHE_MAX_BYTES: u64 = 20 * 1024 * 1024 * 1024;

fn percent_decode_path(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut output: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[index + 1..index + 3]) {
                if let Ok(decoded) = u8::from_str_radix(hex, 16) {
                    output.push(decoded);
                    index += 3;
                    continue;
                }
            }
        }
        output.push(bytes[index]);
        index += 1;
    }
    String::from_utf8(output).unwrap_or_else(|_| value.to_string())
}

fn normalize_import_source_path(value: &str) -> PathBuf {
    let trimmed = value.trim().trim_matches(['"', '\'']);
    let without_scheme = if let Some(rest) = trimmed.strip_prefix("file://localhost") {
        rest
    } else if let Some(rest) = trimmed.strip_prefix("file://") {
        rest
    } else if let Some(rest) = trimmed.strip_prefix("asset://localhost") {
        rest
    } else if let Some(rest) = trimmed.strip_prefix("http://asset.localhost") {
        rest
    } else if let Some(rest) = trimmed.strip_prefix("https://asset.localhost") {
        rest
    } else {
        trimmed
    };
    let decoded = percent_decode_path(without_scheme);
    #[cfg(target_os = "windows")]
    let decoded = decoded
        .strip_prefix('/')
        .filter(|path| path.as_bytes().get(1) == Some(&b':'))
        .unwrap_or(&decoded)
        .to_string();
    PathBuf::from(decoded)
}

fn split_name_and_ext(name: &str) -> (String, String) {
    let sanitized = super::sanitize_filename(name);
    let path = Path::new(&sanitized);
    let stem = path
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("upload")
        .to_string();
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("bin")
        .to_string();
    (stem, extension)
}

struct UploadImagePreparation {
    bytes: Vec<u8>,
    detail: String,
}

fn prepare_uploaded_image_bytes(name: &str, bytes: &[u8]) -> Result<UploadImagePreparation> {
    let started_at = std::time::Instant::now();
    if bytes.len() <= UPLOAD_FAST_PATH_BYTES {
        return Ok(UploadImagePreparation {
            bytes: bytes.to_vec(),
            detail: format!(
                "direct<=4MB totalElapsedMs={}",
                started_at.elapsed().as_millis()
            ),
        });
    }

    let decode_started_at = std::time::Instant::now();
    let image =
        image::load_from_memory(bytes).with_context(|| format!("图片解码失败: {}", name))?;
    let decode_elapsed_ms = decode_started_at.elapsed().as_millis();
    let (width, height) = image.dimensions();
    let longest_edge = width.max(height);
    let start_edge = longest_edge.min(MAX_MODEL_INPUT_EDGE).max(1);
    let mut best: Option<Vec<u8>> = None;
    let mut target_edge = start_edge;
    let mut attempts = 0usize;
    let mut resize_elapsed_ms = 0u128;
    let mut encode_elapsed_ms = 0u128;

    loop {
        let resize_started_at = std::time::Instant::now();
        let prepared = if longest_edge > target_edge {
            let scale = target_edge as f32 / longest_edge as f32;
            let target_width = ((width as f32 * scale).round() as u32).max(1);
            let target_height = ((height as f32 * scale).round() as u32).max(1);
            image.resize(target_width, target_height, FilterType::Triangle)
        } else {
            image.clone()
        };
        resize_elapsed_ms += resize_started_at.elapsed().as_millis();

        for quality in UPLOAD_JPEG_QUALITIES {
            attempts += 1;
            let encode_started_at = std::time::Instant::now();
            let mut encoded = Vec::new();
            let mut encoder = JpegEncoder::new_with_quality(&mut encoded, quality);
            encoder.encode_image(&DynamicImage::ImageRgb8(prepared.to_rgb8()))?;
            encode_elapsed_ms += encode_started_at.elapsed().as_millis();
            let encoded_len = encoded.len();
            best = match best {
                Some(best_bytes) if best_bytes.len() <= encoded_len => Some(best_bytes),
                _ => Some(encoded),
            };
            if encoded_len <= UPLOAD_FAST_PATH_BYTES {
                return Ok(UploadImagePreparation {
                    bytes: best.expect("best upload image"),
                    detail: format!(
                        "background-prepared<=4MB source={} target={} edge={} quality={} attempts={} decodeElapsedMs={} resizeElapsedMs={} encodeElapsedMs={} totalElapsedMs={}",
                        bytes.len(),
                        encoded_len,
                        target_edge,
                        quality,
                        attempts,
                        decode_elapsed_ms,
                        resize_elapsed_ms,
                        encode_elapsed_ms,
                        started_at.elapsed().as_millis()
                    ),
                });
            }
        }

        if target_edge <= MIN_UPLOAD_INPUT_EDGE {
            break;
        }
        target_edge = ((target_edge as f32) * 0.85).round() as u32;
        target_edge = target_edge.max(MIN_UPLOAD_INPUT_EDGE);
    }

    let prepared = best.context("图片压缩失败，未生成可用上传图")?;
    let target_len = prepared.len();
    Ok(UploadImagePreparation {
        bytes: prepared,
        detail: format!(
            "background-prepared-best-effort source={} target={} attempts={} decodeElapsedMs={} resizeElapsedMs={} encodeElapsedMs={} totalElapsedMs={} overTarget={}",
            bytes.len(),
            target_len,
            attempts,
            decode_elapsed_ms,
            resize_elapsed_ms,
            encode_elapsed_ms,
            started_at.elapsed().as_millis(),
            target_len > UPLOAD_FAST_PATH_BYTES
        ),
    })
}

fn prepared_sidecar_path(file_path: &Path) -> PathBuf {
    PathBuf::from(format!("{}.prepared.jpg", file_path.to_string_lossy()))
}

fn preparing_sidecar_path(file_path: &Path) -> PathBuf {
    PathBuf::from(format!("{}.preparing", file_path.to_string_lossy()))
}

fn emit_upload_preprocess_event(
    app: &AppHandle,
    request_id: &str,
    group: &str,
    file_path: &Path,
    source_bytes: usize,
    upload_bytes: Option<usize>,
    status: &str,
    detail: &str,
    elapsed_ms: u128,
) {
    let _ = app.emit(
        "upload-preprocess://completed",
        serde_json::json!({
            "requestId": request_id,
            "group": group,
            "filePath": file_path.to_string_lossy().to_string(),
            "sourceBytes": source_bytes,
            "uploadBytes": upload_bytes,
            "status": status,
            "detail": detail,
            "elapsedMs": elapsed_ms,
        }),
    );
}

fn spawn_upload_preprocess(
    app: AppHandle,
    request_id: String,
    group: String,
    file_path: PathBuf,
    original_name: String,
    source_bytes: usize,
) {
    if source_bytes <= UPLOAD_FAST_PATH_BYTES {
        return;
    }

    let preparing_path = preparing_sidecar_path(&file_path);
    let sidecar_path = prepared_sidecar_path(&file_path);
    if sidecar_path.is_file() {
        return;
    }
    let _ = fs::write(&preparing_path, b"preparing");

    thread::spawn(move || {
        let started_at = std::time::Instant::now();
        let result = (|| -> Result<(usize, String)> {
            let bytes = fs::read(&file_path)
                .with_context(|| format!("读取上传预压缩源图失败: {}", file_path.display()))?;
            let hash_started_at = std::time::Instant::now();
            let source_hash = sha256_hex(&bytes);
            let hash_elapsed_ms = hash_started_at.elapsed().as_millis();
            let cache_dir = upload_prepared_cache_dir(&app)?;
            fs::create_dir_all(&cache_dir)?;
            let cache_path = cache_dir.join(format!("{}.jpg", source_hash));
            if cache_path.is_file() {
                fs::copy(&cache_path, &sidecar_path)?;
                let upload_bytes = fs::metadata(&sidecar_path)
                    .map(|metadata| metadata.len() as usize)
                    .unwrap_or(0);
                return Ok((
                    upload_bytes,
                    format!(
                        "prepared-cache-hit source={} target={} hash={} hashElapsedMs={} totalElapsedMs={}",
                        bytes.len(),
                        upload_bytes,
                        source_hash,
                        hash_elapsed_ms,
                        started_at.elapsed().as_millis()
                    ),
                ));
            }

            let prepared = prepare_uploaded_image_bytes(&original_name, &bytes)?;
            let temp_path = sidecar_path.with_extension("prepared.jpg.tmp");
            fs::write(&temp_path, &prepared.bytes)?;
            fs::rename(&temp_path, &sidecar_path)?;
            let cache_temp_path = cache_path.with_extension(format!(
                "jpg.tmp-{}",
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map(|duration| duration.as_nanos())
                    .unwrap_or(0)
            ));
            if fs::write(&cache_temp_path, &prepared.bytes).is_ok() {
                let _ = fs::rename(&cache_temp_path, &cache_path);
            } else {
                let _ = fs::remove_file(&cache_temp_path);
            }
            Ok((
                prepared.bytes.len(),
                format!(
                    "{} hash={} hashElapsedMs={} cacheStored={}",
                    prepared.detail,
                    source_hash,
                    hash_elapsed_ms,
                    cache_path.is_file()
                ),
            ))
        })();

        match result {
            Ok((upload_bytes, detail)) => emit_upload_preprocess_event(
                &app,
                &request_id,
                &group,
                &file_path,
                source_bytes,
                Some(upload_bytes),
                "completed",
                &detail,
                started_at.elapsed().as_millis(),
            ),
            Err(err) => emit_upload_preprocess_event(
                &app,
                &request_id,
                &group,
                &file_path,
                source_bytes,
                None,
                "failed",
                &err.to_string(),
                started_at.elapsed().as_millis(),
            ),
        }
        let _ = fs::remove_file(&preparing_path);
    });
}

fn prepare_smart_reference_jpeg_bytes(name: &str, bytes: &[u8]) -> Result<Vec<u8>> {
    let image =
        image::load_from_memory(bytes).with_context(|| format!("图片解码失败: {}", name))?;
    let (width, height) = image.dimensions();
    let longest_edge = width.max(height);
    let prepared = if longest_edge > MAX_MODEL_INPUT_EDGE {
        let scale = MAX_MODEL_INPUT_EDGE as f32 / longest_edge as f32;
        let target_width = ((width as f32 * scale).round() as u32).max(1);
        let target_height = ((height as f32 * scale).round() as u32).max(1);
        image.resize(target_width, target_height, FilterType::Triangle)
    } else {
        image
    };
    let mut encoded = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut encoded, SMART_REFERENCE_JPEG_QUALITY);
    encoder.encode_image(&DynamicImage::ImageRgb8(prepared.to_rgb8()))?;
    Ok(encoded)
}

fn default_upload_temp_dir(app: &AppHandle, request_id: &str, group: &str) -> Result<PathBuf> {
    let data_dir = app
        .path()
        .app_data_dir()
        .context("unable to resolve app data directory")?;
    let root = data_dir
        .join("guanghe_uploads")
        .join(super::sanitize_filename(request_id))
        .join(super::sanitize_filename(group));
    fs::create_dir_all(&root)?;
    Ok(root)
}

fn upload_temp_root(app: &AppHandle) -> Result<PathBuf> {
    Ok(app
        .path()
        .app_data_dir()
        .context("unable to resolve app data directory")?
        .join("guanghe_uploads"))
}

fn upload_prepared_cache_dir(app: &AppHandle) -> Result<PathBuf> {
    Ok(upload_temp_root(app)?.join("_prepared_cache"))
}

fn batch_prepared_cache_dir(app: &AppHandle) -> Result<PathBuf> {
    Ok(app
        .path()
        .app_data_dir()
        .context("unable to resolve app data directory")?
        .join("batch-prepared-cache"))
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest.iter().map(|byte| format!("{:02x}", byte)).collect()
}

fn cleanup_batch_prepared_cache(cache_dir: &Path, max_bytes: u64) -> Result<usize> {
    if !cache_dir.is_dir() {
        return Ok(0);
    }

    let mut removed = 0usize;
    let mut entries = Vec::<(PathBuf, u64, SystemTime)>::new();

    for entry in fs::read_dir(cache_dir)? {
        let entry = entry?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let metadata = fs::metadata(&path)?;
        let modified = metadata.modified().unwrap_or(UNIX_EPOCH);
        entries.push((path, metadata.len(), modified));
    }

    let mut total_bytes: u64 = entries.iter().map(|(_, size, _)| *size).sum();
    if total_bytes <= max_bytes {
        return Ok(removed);
    }

    entries.sort_by_key(|(_, _, modified)| *modified);
    for (path, size, _) in entries {
        if total_bytes <= max_bytes {
            break;
        }
        if fs::remove_file(&path).is_ok() {
            total_bytes = total_bytes.saturating_sub(size);
            removed += 1;
        }
    }

    Ok(removed)
}

fn smart_template_reference_root(app: &AppHandle) -> Result<PathBuf> {
    Ok(app
        .path()
        .app_data_dir()
        .context("unable to resolve app data directory")?
        .join("smart-template-references"))
}

fn normalize_reference_kind(kind: &str) -> Result<&'static str, String> {
    match kind {
        "person" | "personReference" => Ok("person"),
        "background" | "backgroundReference" => Ok("background"),
        _ => Err("不支持的智能模板参考图类型".to_string()),
    }
}

fn smart_template_item_dir(app: &AppHandle, scheme_id: &str, item_id: &str) -> Result<PathBuf> {
    Ok(smart_template_reference_root(app)?
        .join(super::sanitize_filename(scheme_id))
        .join(super::sanitize_filename(item_id)))
}

fn ensure_inside_root(root: &Path, path: &Path) -> Result<(), String> {
    let canonical_root = if root.exists() {
        fs::canonicalize(root).map_err(|err| err.to_string())?
    } else {
        root.to_path_buf()
    };
    let canonical_path = if path.exists() {
        fs::canonicalize(path).map_err(|err| err.to_string())?
    } else {
        path.to_path_buf()
    };
    if canonical_path.starts_with(&canonical_root) {
        Ok(())
    } else {
        Err("智能模板参考图路径越界，已拒绝操作".to_string())
    }
}

fn path_is_active(path: &Path, active_roots: &[PathBuf]) -> bool {
    active_roots.iter().any(|active| active.starts_with(path))
}

fn dir_is_expired(path: &Path, cutoff: SystemTime) -> bool {
    fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .map(|modified| modified <= cutoff)
        .unwrap_or(false)
}

pub async fn stage_uploaded_images(
    app: AppHandle,
    request: StageUploadRequest,
) -> Result<StageUploadResponse, String> {
    if request.files.is_empty() {
        return Err("至少需要 1 个上传文件".into());
    }

    let directory = default_upload_temp_dir(&app, &request.request_id, &request.group)
        .map_err(|err| err.to_string())?;
    let mut staged_files = Vec::with_capacity(request.files.len());

    for (index, file) in request.files.iter().enumerate() {
        let source_path = file
            .source_path
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(normalize_import_source_path);
        let source_name = source_path
            .as_ref()
            .and_then(|path| path.file_name())
            .and_then(|value| value.to_str())
            .filter(|value| !value.is_empty())
            .unwrap_or(&file.name);
        let source_name = source_name.to_string();
        let (stem, extension) = split_name_and_ext(&source_name);
        let file_name = format!("{}-{:03}.{}", stem, index + 1, extension);
        let file_path = directory.join(file_name);
        let source_bytes =
            if let Some(source_path) = source_path.as_ref().filter(|path| path.is_file()) {
                fs::copy(&source_path, &file_path).map_err(|err| err.to_string())?;
                fs::metadata(&source_path)
                    .map(|metadata| metadata.len() as usize)
                    .unwrap_or(0)
            } else {
                fs::write(&file_path, &file.bytes).map_err(|err| err.to_string())?;
                file.bytes.len()
            };
        spawn_upload_preprocess(
            app.clone(),
            request.request_id.clone(),
            request.group.clone(),
            file_path.clone(),
            source_name.clone(),
            source_bytes,
        );
        staged_files.push(StagedUploadItem {
            index,
            original_name: source_name,
            file_path: file_path.to_string_lossy().to_string(),
        });
    }

    Ok(StageUploadResponse {
        request_id: request.request_id,
        group: request.group,
        directory: directory.to_string_lossy().to_string(),
        files: staged_files,
    })
}

fn copy_generated_image_to_upload_cache(
    source_path: &Path,
    directory: &Path,
    source_name: &str,
) -> Result<StagedUploadItem> {
    let (stem, extension) = split_name_and_ext(source_name);
    let extension = if extension.trim().is_empty() {
        "png".to_string()
    } else {
        extension
    };
    let file_name = format!("{}-001.{}", stem, extension);
    let file_path = directory.join(file_name);
    fs::copy(source_path, &file_path).with_context(|| {
        format!(
            "生成图复制到上传缓存失败: {} -> {}",
            source_path.to_string_lossy(),
            file_path.to_string_lossy()
        )
    })?;
    Ok(StagedUploadItem {
        index: 0,
        original_name: source_name.to_string(),
        file_path: file_path.to_string_lossy().to_string(),
    })
}

pub async fn prepare_batch_images(
    app: AppHandle,
    request: PrepareBatchImagesRequest,
) -> Result<PrepareBatchImagesResponse, String> {
    let cache_dir = batch_prepared_cache_dir(&app).map_err(|err| err.to_string())?;
    fs::create_dir_all(&cache_dir).map_err(|err| err.to_string())?;
    let removed_cache_files = cleanup_batch_prepared_cache(
        &cache_dir,
        request
            .cache_max_bytes
            .unwrap_or(DEFAULT_BATCH_PREPARED_CACHE_MAX_BYTES),
    )
    .map_err(|err| err.to_string())?;

    let mut items = Vec::new();
    for source in request
        .image_paths
        .iter()
        .filter(|value| !value.trim().is_empty())
    {
        let source_path = normalize_import_source_path(source);
        if !source_path.is_file() {
            continue;
        }
        let started_at = std::time::Instant::now();
        let bytes = fs::read(&source_path)
            .map_err(|err| format!("读取批量预处理图片失败: {}: {}", source_path.display(), err))?;
        let source_bytes = bytes.len();
        if source_bytes <= UPLOAD_FAST_PATH_BYTES {
            items.push(PreparedBatchImageItem {
                source_path: source_path.to_string_lossy().to_string(),
                prepared_path: source_path.to_string_lossy().to_string(),
                source_bytes,
                prepared_bytes: source_bytes,
                cache_hit: true,
                detail: format!(
                    "direct<=4MB totalElapsedMs={}",
                    started_at.elapsed().as_millis()
                ),
            });
            continue;
        }

        let hash_started_at = std::time::Instant::now();
        let source_hash = sha256_hex(&bytes);
        let hash_elapsed_ms = hash_started_at.elapsed().as_millis();
        let cache_path = cache_dir.join(format!("{}.prepared.jpg", source_hash));
        if cache_path.is_file() {
            let _ = set_file_mtime(&cache_path, FileTime::now());
            let prepared_bytes = fs::metadata(&cache_path)
                .map(|metadata| metadata.len() as usize)
                .unwrap_or(0);
            items.push(PreparedBatchImageItem {
                source_path: source_path.to_string_lossy().to_string(),
                prepared_path: cache_path.to_string_lossy().to_string(),
                source_bytes,
                prepared_bytes,
                cache_hit: true,
                detail: format!(
                    "batch-prepared-cache-hit hash={} hashElapsedMs={} totalElapsedMs={}",
                    source_hash,
                    hash_elapsed_ms,
                    started_at.elapsed().as_millis()
                ),
            });
            continue;
        }

        let file_name = source_path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("batch-image");
        let prepared = prepare_uploaded_image_bytes(file_name, &bytes)
            .map_err(|err| format!("批量图片预处理失败: {}: {}", source_path.display(), err))?;
        let temp_path = cache_path.with_extension(format!(
            "jpg.tmp-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|duration| duration.as_nanos())
                .unwrap_or(0)
        ));
        fs::write(&temp_path, &prepared.bytes).map_err(|err| err.to_string())?;
        fs::rename(&temp_path, &cache_path).map_err(|err| err.to_string())?;
        items.push(PreparedBatchImageItem {
            source_path: source_path.to_string_lossy().to_string(),
            prepared_path: cache_path.to_string_lossy().to_string(),
            source_bytes,
            prepared_bytes: prepared.bytes.len(),
            cache_hit: false,
            detail: format!(
                "{} hash={} hashElapsedMs={} totalElapsedMs={}",
                prepared.detail,
                source_hash,
                hash_elapsed_ms,
                started_at.elapsed().as_millis()
            ),
        });
    }

    Ok(PrepareBatchImagesResponse {
        request_id: request.request_id,
        items,
        removed_cache_files,
    })
}

pub async fn import_generated_image_to_upload(
    app: AppHandle,
    request: ImportGeneratedImageRequest,
) -> Result<StageUploadResponse, String> {
    let source_path = normalize_import_source_path(&request.source_path);
    if !source_path.is_file() {
        return Err(format!(
            "源图片不存在: {}（解析路径: {}）",
            request.source_path,
            source_path.to_string_lossy()
        ));
    }
    let source_name = source_path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("generated-image.png")
        .to_string();
    let directory = default_upload_temp_dir(&app, &request.request_id, &request.group)
        .map_err(|err| err.to_string())?;
    let staged_file = copy_generated_image_to_upload_cache(&source_path, &directory, &source_name)
        .map_err(|err| err.to_string())?;
    let source_bytes = fs::metadata(&source_path)
        .map(|metadata| metadata.len() as usize)
        .unwrap_or(0);
    spawn_upload_preprocess(
        app.clone(),
        request.request_id.clone(),
        request.group.clone(),
        PathBuf::from(&staged_file.file_path),
        source_name,
        source_bytes,
    );
    Ok(StageUploadResponse {
        request_id: request.request_id,
        group: request.group,
        directory: directory.to_string_lossy().to_string(),
        files: vec![staged_file],
    })
}

pub async fn save_preview_image(
    app: AppHandle,
    request: SavePreviewImageRequest,
) -> Result<GeneratedImageSummary, String> {
    let output_dir = if let Some(dir) = request
        .output_dir
        .as_ref()
        .filter(|dir| !dir.trim().is_empty())
    {
        PathBuf::from(dir)
    } else {
        super::default_output_dir(&app, &request.request_id).map_err(|err| err.to_string())?
    };
    fs::create_dir_all(&output_dir).map_err(|err| err.to_string())?;
    let (_, source_ext) = split_name_and_ext(&request.name);
    let extension = if source_ext.trim().is_empty() {
        "png".to_string()
    } else {
        source_ext
    };
    let timestamp_stem = super::build_local_time_stem();
    let sequence = super::compute_next_file_sequence(&output_dir, &timestamp_stem);
    let file_path = super::build_file_path(&output_dir, &timestamp_stem, sequence, &extension);
    let temp_path = file_path.with_extension(format!("{}.tmp", extension));
    fs::write(&temp_path, &request.bytes)
        .and_then(|_| fs::rename(&temp_path, &file_path))
        .map_err(|err| err.to_string())?;
    let file_name = file_path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_string();
    Ok(GeneratedImageSummary {
        item_id: "preview-retouch".to_string(),
        style_name: None,
        file_path: file_path.to_string_lossy().to_string(),
        file_name,
        folder_name: output_dir
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("")
            .to_string(),
        mime_type: "image/png".to_string(),
        duration_ms: 0,
    })
}

pub async fn cleanup_staged_uploads(
    app: AppHandle,
    active_file_paths: Vec<String>,
    max_age_secs: Option<u64>,
) -> Result<usize, String> {
    let root = upload_temp_root(&app).map_err(|err| err.to_string())?;
    if !root.is_dir() {
        return Ok(0);
    }

    let active_roots = active_file_paths
        .into_iter()
        .filter(|value| !value.trim().is_empty())
        .map(PathBuf::from)
        .collect::<Vec<_>>();
    let max_age = std::time::Duration::from_secs(max_age_secs.unwrap_or(600));
    let cutoff = SystemTime::now().checked_sub(max_age).unwrap_or(UNIX_EPOCH);
    let mut removed = 0usize;

    for entry in fs::read_dir(&root).map_err(|err| err.to_string())? {
        let entry = entry.map_err(|err| err.to_string())?;
        let request_dir = entry.path();
        if !request_dir.is_dir()
            || path_is_active(&request_dir, &active_roots)
            || !dir_is_expired(&request_dir, cutoff)
        {
            continue;
        }
        if fs::remove_dir_all(&request_dir).is_ok() {
            removed += 1;
        }
    }

    Ok(removed)
}

pub async fn save_smart_template_reference_asset(
    app: AppHandle,
    request: SaveSmartTemplateReferenceAssetRequest,
) -> Result<SaveSmartTemplateReferenceAssetResponse, String> {
    let kind = normalize_reference_kind(&request.kind)?;
    let root = smart_template_reference_root(&app).map_err(|err| err.to_string())?;
    let directory = smart_template_item_dir(&app, &request.scheme_id, &request.item_id)
        .map_err(|err| err.to_string())?;
    fs::create_dir_all(&directory).map_err(|err| err.to_string())?;
    ensure_inside_root(&root, &directory)?;

    let prepared_bytes = prepare_smart_reference_jpeg_bytes(&request.file_name, &request.bytes)
        .map_err(|err| err.to_string())?;
    let file_name = format!("{}.jpg", kind);
    let file_path = directory.join(&file_name);
    ensure_inside_root(&root, &file_path)?;
    fs::write(&file_path, prepared_bytes).map_err(|err| err.to_string())?;

    Ok(SaveSmartTemplateReferenceAssetResponse {
        scheme_id: request.scheme_id,
        item_id: request.item_id,
        kind: kind.to_string(),
        file_path: file_path.to_string_lossy().to_string(),
        file_name,
    })
}

pub async fn delete_smart_template_reference_assets(
    app: AppHandle,
    request: crate::job_types::DeleteSmartTemplateReferenceAssetsRequest,
) -> Result<usize, String> {
    let root = smart_template_reference_root(&app).map_err(|err| err.to_string())?;
    let mut targets = Vec::new();
    if let Some(item_id) = request
        .item_id
        .as_ref()
        .filter(|value| !value.trim().is_empty())
    {
        let item_dir = smart_template_item_dir(&app, &request.scheme_id, item_id)
            .map_err(|err| err.to_string())?;
        if let Some(kind) = request
            .kind
            .as_ref()
            .filter(|value| !value.trim().is_empty())
        {
            let normalized = normalize_reference_kind(kind)?;
            targets.push(item_dir.join(format!("{}.jpg", normalized)));
        } else {
            targets.push(item_dir);
        }
    } else {
        targets.push(root.join(super::sanitize_filename(&request.scheme_id)));
    }

    let mut removed = 0usize;
    for target in targets {
        ensure_inside_root(&root, &target)?;
        if !target.exists() {
            continue;
        }
        let result = if target.is_dir() {
            fs::remove_dir_all(&target)
        } else {
            fs::remove_file(&target)
        };
        if result.is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

pub async fn copy_smart_template_reference_scheme_assets(
    app: AppHandle,
    request: CopySmartTemplateReferenceSchemeAssetsRequest,
) -> Result<CopySmartTemplateReferenceSchemeAssetsResponse, String> {
    let root = smart_template_reference_root(&app).map_err(|err| err.to_string())?;
    let source = root.join(super::sanitize_filename(&request.from_scheme_id));
    let target = root.join(super::sanitize_filename(&request.to_scheme_id));
    ensure_inside_root(&root, &source)?;
    ensure_inside_root(&root, &target)?;
    if !source.is_dir() {
        return Ok(CopySmartTemplateReferenceSchemeAssetsResponse { copied: vec![] });
    }
    fs::create_dir_all(&target).map_err(|err| err.to_string())?;

    let mut copied = Vec::new();
    for item_entry in fs::read_dir(&source).map_err(|err| err.to_string())? {
        let item_entry = item_entry.map_err(|err| err.to_string())?;
        let item_path = item_entry.path();
        if !item_path.is_dir() {
            continue;
        }
        let item_name = item_path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("item");
        let item_target = target.join(item_name);
        fs::create_dir_all(&item_target).map_err(|err| err.to_string())?;
        for file_entry in fs::read_dir(&item_path).map_err(|err| err.to_string())? {
            let file_entry = file_entry.map_err(|err| err.to_string())?;
            let file_path = file_entry.path();
            if !file_path.is_file() {
                continue;
            }
            let file_name = file_path
                .file_name()
                .and_then(|value| value.to_str())
                .unwrap_or("reference.jpg");
            let file_target = item_target.join(file_name);
            ensure_inside_root(&root, &file_target)?;
            fs::copy(&file_path, &file_target).map_err(|err| err.to_string())?;
            copied.push(SmartTemplateReferenceAssetCopy {
                from_path: file_path.to_string_lossy().to_string(),
                to_path: file_target.to_string_lossy().to_string(),
            });
        }
    }
    Ok(CopySmartTemplateReferenceSchemeAssetsResponse { copied })
}

fn remove_empty_dirs(path: &Path, root: &Path) {
    if path == root || !path.is_dir() {
        return;
    }
    if let Ok(mut entries) = fs::read_dir(path) {
        if entries.next().is_none() {
            let _ = fs::remove_dir(path);
            if let Some(parent) = path.parent() {
                remove_empty_dirs(parent, root);
            }
        }
    }
}

pub async fn cleanup_smart_template_reference_assets(
    app: AppHandle,
    request: CleanupSmartTemplateReferenceAssetsRequest,
) -> Result<usize, String> {
    let root = smart_template_reference_root(&app).map_err(|err| err.to_string())?;
    if !root.is_dir() {
        return Ok(0);
    }
    let active_paths = request
        .active_file_paths
        .iter()
        .filter(|value| !value.trim().is_empty())
        .map(|value| normalize_import_source_path(value))
        .filter_map(|path| fs::canonicalize(path).ok())
        .collect::<Vec<_>>();
    let canonical_root = fs::canonicalize(&root).map_err(|err| err.to_string())?;
    let mut removed = 0usize;
    let mut stack = vec![root.clone()];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir).map_err(|err| err.to_string())? {
            let entry = entry.map_err(|err| err.to_string())?;
            let path = entry.path();
            ensure_inside_root(&canonical_root, &path)?;
            if path.is_dir() {
                stack.push(path);
                continue;
            }
            let canonical_path = fs::canonicalize(&path).map_err(|err| err.to_string())?;
            if active_paths.iter().any(|active| active == &canonical_path) {
                continue;
            }
            if fs::remove_file(&path).is_ok() {
                removed += 1;
            }
        }
    }
    for entry in fs::read_dir(&root).map_err(|err| err.to_string())? {
        let entry = entry.map_err(|err| err.to_string())?;
        remove_empty_dirs(&entry.path(), &root);
    }
    Ok(removed)
}

pub async fn check_local_files_exist(
    request: CheckLocalFilesExistRequest,
) -> Result<Vec<LocalFileExistence>, String> {
    Ok(request
        .paths
        .into_iter()
        .map(|path| {
            let normalized = normalize_import_source_path(&path);
            LocalFileExistence {
                path,
                exists: normalized.is_file(),
            }
        })
        .collect())
}

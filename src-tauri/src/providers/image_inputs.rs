use anyhow::{anyhow, Context, Result};
use futures::stream::{self, StreamExt};
use image::{codecs::jpeg::JpegEncoder, imageops::FilterType, DynamicImage, GenericImageView};
use reqwest::Client;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex as StdMutex, OnceLock};
use std::time::{Duration, Instant};

use crate::engine::JobControl;
use crate::image_parser::{
    extract_normalized_images, extract_preferred_remote_image_urls, extract_remote_image_urls,
    summarize_image_response,
};
use crate::job_types::NormalizedImage;

use super::http_retry::ensure_not_canceled;

static IMAGE_INPUT_LOCK: OnceLock<StdMutex<()>> = OnceLock::new();
const REMOTE_IMAGE_DOWNLOAD_CONCURRENCY: usize = 4;
const MODEL_INPUT_REENCODE_BYTES: usize = 4 * 1024 * 1024;
const MODEL_INPUT_MAX_EDGE: u32 = 2048;
const MODEL_INPUT_MIN_EDGE: u32 = 1024;
const MODEL_INPUT_JPEG_QUALITIES: [u8; 3] = [76, 64, 52];
const PREPARED_SIDECAR_WAIT_SECS: u64 = 180;

pub(crate) struct ModelInputPreparation {
    pub bytes: Vec<u8>,
    pub mime_type: String,
    pub source_bytes: usize,
    pub optimized: bool,
    pub detail: String,
}

fn guess_mime_type_from_path(file_path: &str) -> &'static str {
    let normalized = file_path.to_lowercase();
    if normalized.ends_with(".png") {
        "image/png"
    } else if normalized.ends_with(".jpg") || normalized.ends_with(".jpeg") {
        "image/jpeg"
    } else if normalized.ends_with(".webp") {
        "image/webp"
    } else if normalized.ends_with(".gif") {
        "image/gif"
    } else if normalized.ends_with(".bmp") {
        "image/bmp"
    } else {
        "application/octet-stream"
    }
}

fn build_data_url(bytes: &[u8], mime_type: &str) -> String {
    use base64::Engine;
    format!(
        "data:{};base64,{}",
        mime_type,
        base64::engine::general_purpose::STANDARD.encode(bytes)
    )
}

pub(crate) fn prepared_sidecar_path(file_path: &Path) -> PathBuf {
    PathBuf::from(format!("{}.prepared.jpg", file_path.to_string_lossy()))
}

pub(crate) fn preparing_sidecar_path(file_path: &Path) -> PathBuf {
    PathBuf::from(format!("{}.preparing", file_path.to_string_lossy()))
}

pub(crate) fn resolve_prepared_sidecar(file_path: &str) -> Option<PathBuf> {
    let sidecar_path = prepared_sidecar_path(Path::new(file_path));
    sidecar_path
        .is_file()
        .then_some(sidecar_path)
        .filter(|path| {
            fs::metadata(path)
                .map(|metadata| metadata.len() > 0)
                .unwrap_or(false)
        })
}

fn wait_for_prepared_sidecar(
    file_path: &str,
    job_control: Option<&JobControl>,
    request_id: &str,
) -> Option<PathBuf> {
    let source_path = Path::new(file_path);
    let preparing_path = preparing_sidecar_path(source_path);
    if !preparing_path.is_file() {
        return None;
    }

    let started_at = Instant::now();
    if let Some(job_control) = job_control {
        job_control.emit_api_debug(format!(
            "[{}] waiting-prepared-sidecar source={} timeoutSecs={}",
            request_id, file_path, PREPARED_SIDECAR_WAIT_SECS
        ));
    }
    while started_at.elapsed() < Duration::from_secs(PREPARED_SIDECAR_WAIT_SECS) {
        if let Some(sidecar_path) = resolve_prepared_sidecar(file_path) {
            if let Some(job_control) = job_control {
                job_control.emit_api_debug(format!(
                    "[{}] prepared-sidecar-ready source={} sidecar={} waitElapsedMs={}",
                    request_id,
                    file_path,
                    sidecar_path.to_string_lossy(),
                    started_at.elapsed().as_millis()
                ));
            }
            return Some(sidecar_path);
        }
        if !preparing_path.is_file() {
            let resolved = resolve_prepared_sidecar(file_path);
            if let Some(job_control) = job_control {
                job_control.emit_api_debug(format!(
                    "[{}] prepared-sidecar-wait-ended source={} ready={} waitElapsedMs={}",
                    request_id,
                    file_path,
                    resolved.is_some(),
                    started_at.elapsed().as_millis()
                ));
            }
            return resolved;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    let resolved = resolve_prepared_sidecar(file_path);
    if let Some(job_control) = job_control {
        job_control.emit_api_debug(format!(
            "[{}] prepared-sidecar-wait-timeout source={} ready={} waitElapsedMs={}",
            request_id,
            file_path,
            resolved.is_some(),
            started_at.elapsed().as_millis()
        ));
    }
    resolved
}

async fn wait_for_prepared_sidecar_async(
    file_path: &str,
    job_control: Option<&JobControl>,
    request_id: &str,
) -> Option<PathBuf> {
    let source_path = Path::new(file_path);
    let preparing_path = preparing_sidecar_path(source_path);
    if !preparing_path.is_file() {
        return None;
    }

    let started_at = Instant::now();
    if let Some(job_control) = job_control {
        job_control.emit_api_debug(format!(
            "[{}] waiting-prepared-sidecar-async source={} timeoutSecs={}",
            request_id, file_path, PREPARED_SIDECAR_WAIT_SECS
        ));
    }
    while started_at.elapsed() < Duration::from_secs(PREPARED_SIDECAR_WAIT_SECS) {
        if let Some(job_control) = job_control {
            if job_control
                .cancel
                .load(std::sync::atomic::Ordering::Relaxed)
            {
                return None;
            }
        }
        if let Some(sidecar_path) = resolve_prepared_sidecar(file_path) {
            if let Some(job_control) = job_control {
                job_control.emit_api_debug(format!(
                    "[{}] prepared-sidecar-ready-async source={} sidecar={} waitElapsedMs={}",
                    request_id,
                    file_path,
                    sidecar_path.to_string_lossy(),
                    started_at.elapsed().as_millis()
                ));
            }
            return Some(sidecar_path);
        }
        if !preparing_path.is_file() {
            let resolved = resolve_prepared_sidecar(file_path);
            if let Some(job_control) = job_control {
                job_control.emit_api_debug(format!(
                    "[{}] prepared-sidecar-wait-ended-async source={} ready={} waitElapsedMs={}",
                    request_id,
                    file_path,
                    resolved.is_some(),
                    started_at.elapsed().as_millis()
                ));
            }
            return resolved;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    let resolved = resolve_prepared_sidecar(file_path);
    if let Some(job_control) = job_control {
        job_control.emit_api_debug(format!(
            "[{}] prepared-sidecar-wait-timeout-async source={} ready={} waitElapsedMs={}",
            request_id,
            file_path,
            resolved.is_some(),
            started_at.elapsed().as_millis()
        ));
    }
    resolved
}

pub(crate) fn read_model_input_file_with_debug(
    file_path: &str,
    job_control: Option<&JobControl>,
    request_id: &str,
) -> Result<(Vec<u8>, String, String)> {
    if let Some(sidecar_path) = resolve_prepared_sidecar(file_path) {
        let bytes = fs::read(&sidecar_path).with_context(|| {
            format!("failed to read prepared image: {}", sidecar_path.display())
        })?;
        return Ok((
            bytes,
            "image/jpeg".to_string(),
            format!("prepared-sidecar:{}", sidecar_path.to_string_lossy()),
        ));
    }
    if let Some(sidecar_path) = wait_for_prepared_sidecar(file_path, job_control, request_id) {
        let bytes = fs::read(&sidecar_path).with_context(|| {
            format!("failed to read prepared image: {}", sidecar_path.display())
        })?;
        return Ok((
            bytes,
            "image/jpeg".to_string(),
            format!("prepared-sidecar-waited:{}", sidecar_path.to_string_lossy()),
        ));
    }

    let bytes = fs::read(file_path)
        .with_context(|| format!("failed to read staged image: {}", file_path))?;
    Ok((
        bytes,
        guess_mime_type_from_path(file_path).to_string(),
        file_path.to_string(),
    ))
}

pub(crate) async fn read_model_input_file_with_debug_async(
    file_path: &str,
    job_control: Option<&JobControl>,
    request_id: &str,
) -> Result<(Vec<u8>, String, String)> {
    if let Some(sidecar_path) = resolve_prepared_sidecar(file_path) {
        let bytes = tokio::fs::read(&sidecar_path).await.with_context(|| {
            format!("failed to read prepared image: {}", sidecar_path.display())
        })?;
        return Ok((
            bytes,
            "image/jpeg".to_string(),
            format!("prepared-sidecar:{}", sidecar_path.to_string_lossy()),
        ));
    }
    if let Some(sidecar_path) =
        wait_for_prepared_sidecar_async(file_path, job_control, request_id).await
    {
        let bytes = tokio::fs::read(&sidecar_path).await.with_context(|| {
            format!("failed to read prepared image: {}", sidecar_path.display())
        })?;
        return Ok((
            bytes,
            "image/jpeg".to_string(),
            format!("prepared-sidecar-waited:{}", sidecar_path.to_string_lossy()),
        ));
    }

    let bytes = tokio::fs::read(file_path)
        .await
        .with_context(|| format!("failed to read staged image: {}", file_path))?;
    Ok((
        bytes,
        guess_mime_type_from_path(file_path).to_string(),
        file_path.to_string(),
    ))
}

fn encode_jpeg_with_quality(image: &DynamicImage, quality: u8) -> Result<Vec<u8>> {
    let mut encoded = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut encoded, quality);
    encoder.encode_image(&DynamicImage::ImageRgb8(image.to_rgb8()))?;
    Ok(encoded)
}

pub(crate) fn prepare_model_input_for_submission(
    bytes: Vec<u8>,
    mime_type: &str,
) -> Result<ModelInputPreparation> {
    let started_at = Instant::now();
    let source_bytes = bytes.len();
    if bytes.len() <= MODEL_INPUT_REENCODE_BYTES {
        return Ok(ModelInputPreparation {
            bytes,
            mime_type: mime_type.to_string(),
            source_bytes,
            optimized: false,
            detail: format!(
                "direct<=4MB totalElapsedMs={}",
                started_at.elapsed().as_millis()
            ),
        });
    }

    let decode_started_at = Instant::now();
    let image = image::load_from_memory(&bytes)
        .with_context(|| format!("failed to decode image over 4MB: {} bytes", source_bytes))?;
    let decode_elapsed_ms = decode_started_at.elapsed().as_millis();
    let (width, height) = image.dimensions();
    let longest_edge = width.max(height);
    let start_edge = longest_edge.min(MODEL_INPUT_MAX_EDGE).max(1);
    let mut best: Option<(Vec<u8>, u32, u8)> = None;
    let mut target_edge = start_edge;
    let mut attempts = 0usize;
    let mut resize_elapsed_ms = 0u128;
    let mut encode_elapsed_ms = 0u128;

    loop {
        let resize_started_at = Instant::now();
        let prepared = if longest_edge > target_edge {
            let scale = target_edge as f32 / longest_edge as f32;
            let target_width = ((width as f32 * scale).round() as u32).max(1);
            let target_height = ((height as f32 * scale).round() as u32).max(1);
            image.resize(target_width, target_height, FilterType::Triangle)
        } else {
            image.clone()
        };
        resize_elapsed_ms += resize_started_at.elapsed().as_millis();

        for quality in MODEL_INPUT_JPEG_QUALITIES {
            attempts += 1;
            let encode_started_at = Instant::now();
            let encoded = encode_jpeg_with_quality(&prepared, quality)?;
            encode_elapsed_ms += encode_started_at.elapsed().as_millis();
            let encoded_len = encoded.len();
            best = match best {
                Some((best_bytes, best_edge, best_quality)) if best_bytes.len() <= encoded_len => {
                    Some((best_bytes, best_edge, best_quality))
                }
                _ => Some((encoded, target_edge, quality)),
            };
            if encoded_len <= MODEL_INPUT_REENCODE_BYTES {
                let detail = format!(
                    "compressed>4MB source={} target={} edge={} quality={} attempts={} decodeElapsedMs={} resizeElapsedMs={} encodeElapsedMs={} totalElapsedMs={}",
                    source_bytes,
                    encoded_len,
                    target_edge,
                    quality,
                    attempts,
                    decode_elapsed_ms,
                    resize_elapsed_ms,
                    encode_elapsed_ms,
                    started_at.elapsed().as_millis()
                );
                let (bytes, _, _) = best.expect("best encoded image");
                return Ok(ModelInputPreparation {
                    bytes,
                    mime_type: "image/jpeg".to_string(),
                    source_bytes,
                    optimized: true,
                    detail,
                });
            }
        }

        if target_edge <= MODEL_INPUT_MIN_EDGE {
            break;
        }
        target_edge = ((target_edge as f32) * 0.85).round() as u32;
        target_edge = target_edge.max(MODEL_INPUT_MIN_EDGE);
    }

    let (encoded, final_edge, final_quality) = best.context("failed to encode image input")?;
    let encoded_len = encoded.len();
    Ok(ModelInputPreparation {
        bytes: encoded,
        mime_type: "image/jpeg".to_string(),
        source_bytes,
        optimized: true,
        detail: format!(
            "compressed>4MB best-effort source={} target={} edge={} quality={} attempts={} decodeElapsedMs={} resizeElapsedMs={} encodeElapsedMs={} totalElapsedMs={} overTarget={}",
            source_bytes,
            encoded_len,
            final_edge,
            final_quality,
            attempts,
            decode_elapsed_ms,
            resize_elapsed_ms,
            encode_elapsed_ms,
            started_at.elapsed().as_millis(),
            encoded_len > MODEL_INPUT_REENCODE_BYTES
        ),
    })
}

fn emit_model_input_debug(
    job_control: Option<&JobControl>,
    request_id: &str,
    group: &str,
    index: usize,
    source: &str,
    prepared: &ModelInputPreparation,
) {
    if let Some(job_control) = job_control {
        job_control.emit_api_debug(format!(
            "[{}] model-input-prepared group={} index={} source={} sourceBytes={} uploadBytes={} optimized={} mimeType={} detail={}",
            request_id,
            group,
            index,
            source,
            prepared.source_bytes,
            prepared.bytes.len(),
            prepared.optimized,
            prepared.mime_type,
            prepared.detail
        ));
    }
}

fn normalize_remote_image_mime(content_type: Option<&str>, url: &str) -> String {
    let value = content_type.unwrap_or("").to_ascii_lowercase();
    if value.contains("png") || url.to_ascii_lowercase().contains(".png") {
        "image/png".to_string()
    } else if value.contains("webp") || url.to_ascii_lowercase().contains(".webp") {
        "image/webp".to_string()
    } else if value.contains("gif") || url.to_ascii_lowercase().contains(".gif") {
        "image/gif".to_string()
    } else {
        "image/jpeg".to_string()
    }
}

async fn download_remote_image(
    client: &Client,
    job_control: &JobControl,
    request_id: &str,
    url_index: usize,
    url_total: usize,
    url: &str,
) -> Result<NormalizedImage> {
    ensure_not_canceled(job_control)?;
    let started_at = Instant::now();
    job_control.emit_api_debug(format!(
        "[{}] remote-image-download-url-start urlIndex={}/{}",
        request_id, url_index, url_total
    ));
    let response = client.get(url).send().await?;
    let status = response.status();
    let content_length = response.content_length().unwrap_or(0);
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_string();
    job_control.emit_api_debug(format!(
        "[{}] remote-image-download-headers urlIndex={}/{} status={} contentLength={} contentType={} elapsedMs={}",
        request_id,
        url_index,
        url_total,
        status.as_u16(),
        content_length,
        content_type,
        started_at.elapsed().as_millis()
    ));
    if !status.is_success() {
        return Err(anyhow!(
            "remote image download failed {}: {}",
            status.as_u16(),
            url
        ));
    }
    let mime_type = normalize_remote_image_mime(Some(&content_type), url);
    let bytes = response.bytes().await?.to_vec();
    if bytes.is_empty() {
        return Err(anyhow!("remote image bytes are empty"));
    }
    job_control.emit_api_debug(format!(
        "[{}] remote-image-download-url-complete urlIndex={}/{} bytes={} elapsedMs={}",
        request_id,
        url_index,
        url_total,
        bytes.len(),
        started_at.elapsed().as_millis()
    ));
    Ok(NormalizedImage {
        extension: if mime_type.contains("png") {
            "png".to_string()
        } else if mime_type.contains("webp") {
            "webp".to_string()
        } else if mime_type.contains("gif") {
            "gif".to_string()
        } else {
            "jpg".to_string()
        },
        mime_type: mime_type.clone(),
        data_url: build_data_url(&bytes, &mime_type),
        bytes,
    })
}

async fn download_remote_images(
    client: &Client,
    job_control: &JobControl,
    request_id: &str,
    remote_urls: Vec<String>,
) -> (Vec<NormalizedImage>, String) {
    if remote_urls.is_empty() {
        return (Vec::new(), String::new());
    }

    job_control.emit_api_debug(format!(
        "[{}] remote-image-download-start urls={} concurrency={}",
        request_id,
        remote_urls.len(),
        REMOTE_IMAGE_DOWNLOAD_CONCURRENCY
    ));

    let batch_started_at = Instant::now();
    let url_total = remote_urls.len();
    let results = stream::iter(remote_urls.into_iter().enumerate())
        .map(|(index, url)| async move {
            let result =
                download_remote_image(client, job_control, request_id, index + 1, url_total, &url)
                    .await;
            (index, result)
        })
        .buffer_unordered(REMOTE_IMAGE_DOWNLOAD_CONCURRENCY)
        .collect::<Vec<_>>()
        .await;

    let mut images = Vec::new();
    let mut last_error = String::new();
    let mut seen = std::collections::HashSet::new();

    for (_, result) in results {
        match result {
            Ok(image) => {
                if seen.insert(image.data_url.clone()) {
                    images.push(image);
                }
            }
            Err(err) => {
                last_error = err.to_string();
            }
        }
    }

    job_control.emit_api_debug(format!(
        "[{}] remote-image-download-complete success={} bytes={} elapsedMs={} lastError={}",
        request_id,
        images.len(),
        images.iter().map(|image| image.bytes.len()).sum::<usize>(),
        batch_started_at.elapsed().as_millis(),
        if last_error.is_empty() {
            "none"
        } else {
            last_error.as_str()
        }
    ));

    (images, last_error)
}

pub(crate) async fn extract_images_from_response(
    client: &Client,
    job_control: &JobControl,
    request_id: &str,
    value: &Value,
) -> Result<Vec<NormalizedImage>> {
    let response_started_at = Instant::now();
    let url_scan_started_at = Instant::now();
    let mut remote_urls = extract_preferred_remote_image_urls(value);
    let preferred_url_count = remote_urls.len();
    let used_generic_url_fallback = if remote_urls.is_empty() {
        remote_urls = extract_remote_image_urls(value);
        true
    } else {
        false
    };
    let url_scan_elapsed_ms = url_scan_started_at.elapsed().as_millis();
    job_control.emit_api_debug(format!(
        "[{}] image-response-url-scan remoteUrls={} preferredUrls={} genericFallback={} elapsedMs={}",
        request_id,
        remote_urls.len(),
        preferred_url_count,
        used_generic_url_fallback,
        url_scan_elapsed_ms
    ));
    if !remote_urls.is_empty() {
        let remote_url_count = remote_urls.len();
        let remote_started_at = Instant::now();
        let (images, last_remote_error) =
            download_remote_images(client, job_control, request_id, remote_urls).await;
        let remote_elapsed_ms = remote_started_at.elapsed().as_millis();
        if !images.is_empty() {
            log::info!(
                "[{}] extracted images via remote urls, count={}",
                request_id,
                images.len()
            );
            job_control.emit_api_debug(format!(
                "[{}] image-response-selected source=remote-url images={} urlScanElapsedMs={} remoteElapsedMs={} base64Skipped=true totalElapsedMs={}",
                request_id,
                images.len(),
                url_scan_elapsed_ms,
                remote_elapsed_ms,
                response_started_at.elapsed().as_millis()
            ));
            return Ok(images);
        }

        job_control.emit_api_debug(format!(
            "[{}] image-response-remote-url-fallback remoteUrlCount={} remoteElapsedMs={} reason={}",
            request_id,
            remote_url_count,
            remote_elapsed_ms,
            if last_remote_error.is_empty() {
                "no remote images downloaded"
            } else {
                last_remote_error.as_str()
            }
        ));
    }

    let base64_started_at = Instant::now();
    match extract_normalized_images(value) {
        Ok(images) => {
            job_control.emit_api_debug(format!(
                "[{}] image-response-selected source=base64 images={} bytes={} urlScanElapsedMs={} base64ElapsedMs={} totalElapsedMs={}",
                request_id,
                images.len(),
                images.iter().map(|image| image.bytes.len()).sum::<usize>(),
                url_scan_elapsed_ms,
                base64_started_at.elapsed().as_millis(),
                response_started_at.elapsed().as_millis()
            ));
            Ok(images)
        }
        Err(base_error) => Err(anyhow!(
            "{} | remote_url_count={} | {}",
            base_error,
            extract_remote_image_urls(value).len(),
            summarize_image_response(value)
        )),
    }
}

pub(crate) fn resolve_request_images_with_debug(
    inline_images: &[String],
    file_paths: &[String],
    _label_mode: &str,
    _label: &str,
    job_control: Option<&JobControl>,
    request_id: &str,
    group: &str,
) -> Result<Vec<String>> {
    let mut resolved = Vec::with_capacity(file_paths.len() + inline_images.len());
    if !file_paths.is_empty() {
        let _guard = IMAGE_INPUT_LOCK
            .get_or_init(|| StdMutex::new(()))
            .lock()
            .map_err(|_| anyhow!("image input lock poisoned"))?;
        for (index, file_path) in file_paths.iter().enumerate() {
            let (bytes, mime_type, source_label) =
                read_model_input_file_with_debug(file_path, job_control, request_id)?;
            let prepared = prepare_model_input_for_submission(bytes, &mime_type)?;
            emit_model_input_debug(
                job_control,
                request_id,
                group,
                index + 1,
                &source_label,
                &prepared,
            );
            resolved.push(build_data_url(&prepared.bytes, &prepared.mime_type));
        }
    }

    for (index, image) in inline_images
        .iter()
        .filter(|value| !value.trim().is_empty())
        .enumerate()
    {
        let normalized = crate::image_parser::normalize_image_data(image, None)?;
        let prepared = prepare_model_input_for_submission(normalized.bytes, &normalized.mime_type)?;
        emit_model_input_debug(
            job_control,
            request_id,
            group,
            file_paths.len() + index + 1,
            "inline-memory",
            &prepared,
        );
        resolved.push(build_data_url(&prepared.bytes, &prepared.mime_type));
    }

    Ok(resolved)
}

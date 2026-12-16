use anyhow::{anyhow, Context, Result};
use image::GrayImage;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use tauri::AppHandle;
use uuid::Uuid;

use crate::process_utils::hidden_command;

const MAX_SOURCE_DURATION_SECONDS: f64 = 60.25;
const MAX_RELAY_BYTES: u64 = 50 * 1024 * 1024;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplicationProjectCreateRequest {
    pub output_dir: String,
    pub source_video_path: String,
    #[serde(default)]
    pub product_image_paths: Vec<String>,
    #[serde(default)]
    pub trim_start_seconds: f64,
    #[serde(default = "default_trim_end_seconds")]
    pub trim_end_seconds: f64,
}

fn default_trim_end_seconds() -> f64 {
    4.0
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplicationProjectCreateResponse {
    pub project_id: String,
    pub project_root: String,
    pub source_video_path: String,
    pub relay_source_path: String,
    pub product_image_paths: Vec<String>,
    pub duration_seconds: f64,
    pub analysis_duration_seconds: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplicationProjectSaveRequest {
    pub project_root: String,
    pub project: Value,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplicationProjectLoadRequest {
    pub project_root: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplicationProjectListRequest {
    pub output_dir: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplicationFrameShotRequest {
    pub shot_id: String,
    pub start_seconds: f64,
    pub end_seconds: f64,
    #[serde(default)]
    pub candidate_times_seconds: Vec<f64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplicationFramesExtractRequest {
    pub project_root: String,
    pub video_path: String,
    pub shots: Vec<ReplicationFrameShotRequest>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplicationFrameCandidate {
    pub id: String,
    pub shot_id: String,
    pub file_path: String,
    pub timestamp_seconds: f64,
    pub sharpness: f64,
    pub selected: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplicationComposeSegment {
    pub shot_id: String,
    pub file_path: String,
    pub duration_seconds: f64,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplicationTranscriptEntry {
    pub shot_id: String,
    pub start_seconds: f64,
    pub end_seconds: f64,
    pub text: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplicationComposeRequest {
    pub project_root: String,
    pub project_id: String,
    pub aspect_ratio: String,
    pub video_resolution: String,
    pub segments: Vec<ReplicationComposeSegment>,
    #[serde(default)]
    pub transcript: Vec<ReplicationTranscriptEntry>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplicationComposeResponse {
    pub file_path: String,
    pub file_name: String,
    pub duration_seconds: f64,
}

pub async fn create_project(
    _app: AppHandle,
    request: ReplicationProjectCreateRequest,
) -> Result<ReplicationProjectCreateResponse, String> {
    create_project_inner(request)
        .await
        .map_err(|error| error.to_string())
}

async fn create_project_inner(
    request: ReplicationProjectCreateRequest,
) -> Result<ReplicationProjectCreateResponse> {
    let output_dir = absolute_directory(&request.output_dir, "保存目录")?;
    let source = absolute_file(&request.source_video_path, "原视频")?;
    let duration_seconds = probe_duration_seconds(&source).await?;
    if duration_seconds <= 0.0 || duration_seconds > MAX_SOURCE_DURATION_SECONDS {
        return Err(anyhow!(
            "首版视频复刻仅支持最长60秒视频，当前约{duration_seconds:.1}秒"
        ));
    }
    let (trim_start_seconds, analysis_duration_seconds) = resolve_trim_window(
        duration_seconds,
        request.trim_start_seconds,
        request.trim_end_seconds,
    )?;

    let project_id = format!("vr-{}", Uuid::new_v4().simple());
    let root = output_dir.join("video-replication").join(&project_id);
    for folder in [
        "source",
        "products",
        "frames",
        "scene-images",
        "segments",
        "transcript",
        "final",
    ] {
        tokio::fs::create_dir_all(root.join(folder)).await?;
    }

    let source_name = safe_file_name(&source, "source.mp4");
    let copied_source = root.join("source").join(source_name);
    tokio::fs::copy(&source, &copied_source)
        .await
        .with_context(|| format!("复制原视频失败：{}", source.display()))?;

    let mut copied_products = Vec::new();
    for (index, value) in request.product_image_paths.iter().take(9).enumerate() {
        let path = absolute_file(value, "商品图")?;
        let extension = path
            .extension()
            .and_then(|item| item.to_str())
            .unwrap_or("png");
        let target = root
            .join("products")
            .join(format!("product-{}.{}", index + 1, extension));
        tokio::fs::copy(&path, &target).await?;
        copied_products.push(target.to_string_lossy().to_string());
    }
    if copied_products.is_empty() {
        return Err(anyhow!("至少需要一张商品图"));
    }

    let relay_source = prepare_relay_source(
        &copied_source,
        &root,
        analysis_duration_seconds,
        trim_start_seconds,
        request.trim_end_seconds,
    )
    .await?;
    Ok(ReplicationProjectCreateResponse {
        project_id,
        project_root: root.to_string_lossy().to_string(),
        source_video_path: copied_source.to_string_lossy().to_string(),
        relay_source_path: relay_source.to_string_lossy().to_string(),
        product_image_paths: copied_products,
        duration_seconds,
        analysis_duration_seconds,
    })
}

pub async fn save_project(request: ReplicationProjectSaveRequest) -> Result<(), String> {
    let root = validate_project_root(&request.project_root)?;
    tokio::fs::create_dir_all(&root)
        .await
        .map_err(|error| error.to_string())?;
    let bytes = serde_json::to_vec_pretty(&request.project).map_err(|error| error.to_string())?;
    let temp = root.join("project.json.tmp");
    let target = root.join("project.json");
    tokio::fs::write(&temp, bytes)
        .await
        .map_err(|error| error.to_string())?;
    if target.exists() {
        tokio::fs::remove_file(&target)
            .await
            .map_err(|error| error.to_string())?;
    }
    tokio::fs::rename(&temp, &target)
        .await
        .map_err(|error| error.to_string())
}

pub async fn load_project(request: ReplicationProjectLoadRequest) -> Result<Value, String> {
    let root = validate_project_root(&request.project_root)?;
    let bytes = tokio::fs::read(root.join("project.json"))
        .await
        .map_err(|error| error.to_string())?;
    serde_json::from_slice(&bytes).map_err(|error| format!("项目文件无法解析：{error}"))
}

pub async fn list_projects(request: ReplicationProjectListRequest) -> Result<Vec<Value>, String> {
    let output =
        absolute_directory(&request.output_dir, "保存目录").map_err(|error| error.to_string())?;
    let root = output.join("video-replication");
    if !root.is_dir() {
        return Ok(Vec::new());
    }
    let mut entries = tokio::fs::read_dir(&root)
        .await
        .map_err(|error| error.to_string())?;
    let mut projects = Vec::new();
    while let Some(entry) = entries
        .next_entry()
        .await
        .map_err(|error| error.to_string())?
    {
        let manifest = entry.path().join("project.json");
        if !manifest.is_file() {
            continue;
        }
        if let Ok(bytes) = tokio::fs::read(&manifest).await {
            if let Ok(value) = serde_json::from_slice::<Value>(&bytes) {
                projects.push(value);
            }
        }
    }
    projects.sort_by(|left, right| {
        let left = left
            .get("updatedAt")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let right = right
            .get("updatedAt")
            .and_then(Value::as_str)
            .unwrap_or_default();
        right.cmp(left)
    });
    projects.truncate(50);
    Ok(projects)
}

pub async fn extract_frames(
    request: ReplicationFramesExtractRequest,
) -> Result<Vec<ReplicationFrameCandidate>, String> {
    extract_frames_inner(request)
        .await
        .map_err(|error| error.to_string())
}

async fn extract_frames_inner(
    request: ReplicationFramesExtractRequest,
) -> Result<Vec<ReplicationFrameCandidate>> {
    let root = validate_project_root(&request.project_root).map_err(anyhow::Error::msg)?;
    let video = absolute_file(&request.video_path, "原视频")?;
    let frames_dir = root.join("frames");
    tokio::fs::create_dir_all(&frames_dir).await?;
    let mut all = Vec::new();
    for shot in request.shots.iter().take(80) {
        let start = shot.start_seconds.max(0.0);
        let end = shot.end_seconds.max(start + 0.05);
        let times = resolve_candidate_times(start, end, &shot.candidate_times_seconds);
        let safe_shot = sanitize_id(&shot.shot_id);
        let mut candidates = Vec::new();
        for (index, timestamp) in times.into_iter().enumerate() {
            let path = frames_dir.join(format!("{}-{}.png", safe_shot, index + 1));
            extract_frame(&video, &path, timestamp).await?;
            let (sharpness, selection_score) = frame_selection_score(&path, timestamp, start, end)?;
            candidates.push((
                ReplicationFrameCandidate {
                    id: format!("{}-{}", safe_shot, index + 1),
                    shot_id: shot.shot_id.clone(),
                    file_path: path.to_string_lossy().to_string(),
                    timestamp_seconds: timestamp,
                    sharpness,
                    selected: false,
                },
                selection_score,
            ));
        }
        if let Some(best_index) = candidates
            .iter()
            .enumerate()
            .max_by(|(_, (_, a)), (_, (_, b))| a.total_cmp(b))
            .map(|(index, _)| index)
        {
            let (mut best, _) = candidates.swap_remove(best_index);
            best.selected = true;
            for (discarded, _) in candidates {
                let _ = tokio::fs::remove_file(&discarded.file_path).await;
            }
            all.push(best);
        }
    }
    Ok(all)
}

fn resolve_candidate_times(start: f64, end: f64, preferred: &[f64]) -> Vec<f64> {
    let span = (end - start).max(0.05);
    let fallback = [
        start + span * 0.18,
        start + span * 0.45,
        start + span * 0.68,
    ];
    let mut times = Vec::with_capacity(3);
    for value in preferred.iter().copied().chain(fallback) {
        if !value.is_finite() || value < start || value > end {
            continue;
        }
        let progress = (value - start) / span;
        if !(0.05..=0.78).contains(&progress) {
            continue;
        }
        if times
            .iter()
            .any(|existing: &f64| (*existing - value).abs() < 0.01)
        {
            continue;
        }
        times.push(value);
        if times.len() == 3 {
            break;
        }
    }
    while times.len() < 3 {
        times.push(fallback[times.len()]);
    }
    times
}

pub async fn compose(
    request: ReplicationComposeRequest,
) -> Result<ReplicationComposeResponse, String> {
    compose_inner(request)
        .await
        .map_err(|error| error.to_string())
}

async fn compose_inner(request: ReplicationComposeRequest) -> Result<ReplicationComposeResponse> {
    let root = validate_project_root(&request.project_root).map_err(anyhow::Error::msg)?;
    if request.segments.is_empty() {
        return Err(anyhow!("没有可合成的视频片段"));
    }
    write_transcript_files(&root, &request.transcript).await?;
    let (width, height) = target_size(&request.aspect_ratio, &request.video_resolution);
    let work = root.join("final").join("compose-work");
    tokio::fs::create_dir_all(&work).await?;
    let mut normalized = Vec::new();
    let mut total = 0.0;
    for (index, segment) in request.segments.iter().enumerate() {
        let source = absolute_file(&segment.file_path, "视频片段")?;
        let duration = segment.duration_seconds.clamp(0.2, 60.0);
        total += duration;
        let output = work.join(format!("segment-{index:03}.mp4"));
        let filter = format!(
            "scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:black,fps=30"
        );
        let status = hidden_command("ffmpeg")
            .arg("-y")
            .arg("-i")
            .arg(&source)
            .args(["-t", &format!("{duration:.3}"), "-vf", &filter])
            .args([
                "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
            ])
            .args([
                "-c:a",
                "aac",
                "-ar",
                "48000",
                "-ac",
                "2",
                "-af",
                "loudnorm=I=-16:TP=-1.5:LRA=11",
            ])
            .args(["-movflags", "+faststart"])
            .arg(&output)
            .status()
            .await
            .context("执行FFmpeg片段标准化失败")?;
        if !status.success() {
            return Err(anyhow!("镜头 {} 标准化失败", segment.shot_id));
        }
        normalized.push(output);
    }
    let list_path = work.join("concat.txt");
    let list = normalized
        .iter()
        .map(|path| {
            let escaped = path
                .to_string_lossy()
                .replace('\\', "/")
                .replace('\'', "'\\''");
            format!("file '{escaped}'")
        })
        .collect::<Vec<_>>()
        .join("\n");
    tokio::fs::write(&list_path, list).await?;
    let project_id = sanitize_id(&request.project_id);
    let final_dir = root.join("final");
    let temp = final_dir.join(format!("replication-{project_id}.tmp.mp4"));
    let target = final_dir.join(format!("replication-{project_id}.mp4"));
    let status = hidden_command("ffmpeg")
        .arg("-y")
        .args(["-f", "concat", "-safe", "0", "-i"])
        .arg(&list_path)
        .args(["-c", "copy", "-movflags", "+faststart"])
        .arg(&temp)
        .status()
        .await
        .context("执行FFmpeg视频拼接失败")?;
    if !status.success() {
        return Err(anyhow!("视频片段拼接失败"));
    }
    if target.exists() {
        tokio::fs::remove_file(&target).await?;
    }
    tokio::fs::rename(&temp, &target).await?;
    Ok(ReplicationComposeResponse {
        file_name: target
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("replication.mp4")
            .to_string(),
        file_path: target.to_string_lossy().to_string(),
        duration_seconds: total,
    })
}

async fn write_transcript_files(root: &Path, entries: &[ReplicationTranscriptEntry]) -> Result<()> {
    let directory = root.join("transcript");
    tokio::fs::create_dir_all(&directory).await?;
    let json = serde_json::to_vec_pretty(entries)?;
    let json_temp = directory.join("transcript.json.tmp");
    let json_target = directory.join("transcript.json");
    tokio::fs::write(&json_temp, json).await?;
    replace_file(&json_temp, &json_target).await?;

    let srt = entries
        .iter()
        .enumerate()
        .filter(|(_, entry)| !entry.text.trim().is_empty())
        .map(|(index, entry)| {
            format!(
                "{}\n{} --> {}\n{}",
                index + 1,
                srt_timestamp(entry.start_seconds),
                srt_timestamp(entry.end_seconds.max(entry.start_seconds + 0.05)),
                entry.text.trim()
            )
        })
        .collect::<Vec<_>>()
        .join("\n\n");
    let srt_temp = directory.join("transcript.srt.tmp");
    let srt_target = directory.join("transcript.srt");
    tokio::fs::write(&srt_temp, srt).await?;
    replace_file(&srt_temp, &srt_target).await
}

async fn replace_file(temp: &Path, target: &Path) -> Result<()> {
    if target.exists() {
        tokio::fs::remove_file(target).await?;
    }
    tokio::fs::rename(temp, target).await?;
    Ok(())
}

fn srt_timestamp(seconds: f64) -> String {
    let millis = (seconds.max(0.0) * 1000.0).round() as u64;
    let hours = millis / 3_600_000;
    let minutes = (millis % 3_600_000) / 60_000;
    let seconds = (millis % 60_000) / 1000;
    let millis = millis % 1000;
    format!("{hours:02}:{minutes:02}:{seconds:02},{millis:03}")
}

fn absolute_directory(value: &str, label: &str) -> Result<PathBuf> {
    let path = PathBuf::from(value.trim());
    if !path.is_absolute() || !path.is_dir() {
        return Err(anyhow!("{label}不存在或不是绝对目录"));
    }
    Ok(path)
}

fn absolute_file(value: &str, label: &str) -> Result<PathBuf> {
    let path = PathBuf::from(value.trim());
    if !path.is_absolute() || !path.is_file() {
        return Err(anyhow!("{label}不存在或不是绝对文件路径"));
    }
    Ok(path)
}

fn validate_project_root(value: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(value.trim());
    if !path.is_absolute() || path.file_name().and_then(|item| item.to_str()).is_none() {
        return Err("视频复刻项目目录无效".to_string());
    }
    let parent_is_replication = path
        .parent()
        .and_then(Path::file_name)
        .and_then(|item| item.to_str())
        .is_some_and(|item| item == "video-replication");
    if !parent_is_replication {
        return Err("视频复刻项目必须位于video-replication目录".to_string());
    }
    Ok(path)
}

fn safe_file_name(path: &Path, fallback: &str) -> String {
    path.file_name()
        .and_then(|value| value.to_str())
        .filter(|value| !value.contains(['/', '\\']))
        .unwrap_or(fallback)
        .to_string()
}

fn sanitize_id(value: &str) -> String {
    let output: String = value
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_'))
        .take(80)
        .collect();
    if output.is_empty() {
        "item".to_string()
    } else {
        output
    }
}

async fn probe_duration_seconds(path: &Path) -> Result<f64> {
    let output = hidden_command("ffprobe")
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
        ])
        .arg(path)
        .output()
        .await
        .context("内置FFprobe视频信息组件缺失或损坏")?;
    if !output.status.success() {
        return Err(anyhow!("ffprobe读取视频时长失败"));
    }
    String::from_utf8_lossy(&output.stdout)
        .trim()
        .parse::<f64>()
        .context("解析视频时长失败")
}

fn resolve_trim_window(duration: f64, trim_start: f64, trim_end: f64) -> Result<(f64, f64)> {
    if !trim_start.is_finite() || !trim_end.is_finite() || trim_start < 0.0 || trim_end < 0.0 {
        return Err(anyhow!("头尾裁剪秒数必须是大于等于0的有效数字"));
    }
    let usable = duration - trim_start - trim_end;
    if usable < 0.5 {
        return Err(anyhow!(
            "头尾裁剪后可分析视频不足0.5秒：原片{duration:.1}秒，裁剪开头{trim_start:.1}秒，裁剪结尾{trim_end:.1}秒"
        ));
    }
    Ok((trim_start, usable))
}

async fn prepare_relay_source(
    source: &Path,
    root: &Path,
    duration: f64,
    trim_start: f64,
    trim_end: f64,
) -> Result<PathBuf> {
    let needs_trim = trim_start > 0.001 || trim_end > 0.001;
    if !needs_trim && tokio::fs::metadata(source).await?.len() <= MAX_RELAY_BYTES {
        return Ok(source.to_path_buf());
    }
    let target = root.join("source").join("analysis-proxy.mp4");
    let total_bitrate =
        (((MAX_RELAY_BYTES - 2 * 1024 * 1024) as f64 * 8.0) / duration.max(1.0)) as u64;
    let video_bitrate = total_bitrate
        .saturating_sub(64_000)
        .clamp(250_000, 8_000_000);
    let mut command = hidden_command("ffmpeg");
    command.arg("-y");
    if trim_start > 0.001 {
        command.args(["-ss", &format!("{trim_start:.3}")]);
    }
    let status = command
        .arg("-i")
        .arg(source)
        .args(["-t", &format!("{duration:.3}")])
        .args(["-map", "0:v:0", "-map", "0:a?"])
        .args([
            "-vf",
            "scale='min(1280,iw)':-2",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
        ])
        .args([
            "-b:v",
            &video_bitrate.to_string(),
            "-maxrate",
            &video_bitrate.to_string(),
            "-bufsize",
            &(video_bitrate * 2).to_string(),
        ])
        .args(["-c:a", "aac", "-b:a", "64000", "-movflags", "+faststart"])
        .arg(&target)
        .status()
        .await
        .context("生成裁剪后的OSS分析视频失败")?;
    if !status.success() || tokio::fs::metadata(&target).await?.len() > MAX_RELAY_BYTES {
        return Err(anyhow!("自动裁剪或生成50MB以内分析视频失败"));
    }
    Ok(target)
}

async fn extract_frame(video: &Path, target: &Path, timestamp: f64) -> Result<()> {
    let status = hidden_command("ffmpeg")
        .arg("-y")
        .args(["-ss", &format!("{:.3}", timestamp.max(0.0))])
        .arg("-i")
        .arg(video)
        .args(["-frames:v", "1", "-compression_level", "4"])
        .arg(target)
        .status()
        .await
        .context("执行FFmpeg高清抽帧失败")?;
    if !status.success() {
        return Err(anyhow!("FFmpeg高清抽帧失败"));
    }
    Ok(())
}

fn frame_selection_score(path: &Path, timestamp: f64, start: f64, end: f64) -> Result<(f64, f64)> {
    let image = image::open(path)?.to_luma8();
    if image.width() < 3 || image.height() < 3 {
        return Ok((0.0, 0.0));
    }
    let sharpness = laplacian_variance(&image);
    let content_factor = natural_content_factor(&image);
    let progress = ((timestamp - start) / (end - start).max(0.05)).clamp(0.0, 1.0);
    let temporal_factor = if progress > 0.72 {
        0.35
    } else if progress > 0.64 {
        0.72
    } else if progress < 0.08 {
        0.65
    } else {
        1.0
    };
    let selection_score = (sharpness.max(0.0) + 1.0).ln() * content_factor * temporal_factor;
    Ok((sharpness, selection_score))
}

fn natural_content_factor(image: &GrayImage) -> f64 {
    let pixel_count = (image.width() as f64 * image.height() as f64).max(1.0);
    let mut histogram = [0_u64; 256];
    let mut dark = 0_u64;
    let mut flat_neighbors = 0_u64;
    let mut neighbor_count = 0_u64;
    for y in 0..image.height() {
        for x in 0..image.width() {
            let value = image.get_pixel(x, y)[0];
            histogram[value as usize] += 1;
            if value < 38 {
                dark += 1;
            }
            if x > 0 {
                neighbor_count += 1;
                if value.abs_diff(image.get_pixel(x - 1, y)[0]) <= 3 {
                    flat_neighbors += 1;
                }
            }
            if y > 0 {
                neighbor_count += 1;
                if value.abs_diff(image.get_pixel(x, y - 1)[0]) <= 3 {
                    flat_neighbors += 1;
                }
            }
        }
    }
    let entropy = histogram.iter().fold(0.0, |total, count| {
        if *count == 0 {
            total
        } else {
            let probability = *count as f64 / pixel_count;
            total - probability * probability.log2()
        }
    });
    let dark_ratio = dark as f64 / pixel_count;
    let flat_ratio = flat_neighbors as f64 / (neighbor_count as f64).max(1.0);
    let mut factor = ((entropy - 2.5) / 3.5).clamp(0.15, 1.0);
    if dark_ratio > 0.68 && entropy < 5.2 {
        factor *= 0.35;
    }
    if flat_ratio > 0.82 {
        factor *= 0.45;
    }
    factor.clamp(0.05, 1.0)
}

fn laplacian_variance(image: &GrayImage) -> f64 {
    let mut count = 0.0;
    let mut sum = 0.0;
    let mut square_sum = 0.0;
    for y in 1..image.height() - 1 {
        for x in 1..image.width() - 1 {
            let center = image.get_pixel(x, y)[0] as f64 * 4.0;
            let value = center
                - image.get_pixel(x - 1, y)[0] as f64
                - image.get_pixel(x + 1, y)[0] as f64
                - image.get_pixel(x, y - 1)[0] as f64
                - image.get_pixel(x, y + 1)[0] as f64;
            count += 1.0;
            sum += value;
            square_sum += value * value;
        }
    }
    if count == 0.0 {
        0.0
    } else {
        square_sum / count - (sum / count).powi(2)
    }
}

fn target_size(ratio: &str, resolution: &str) -> (u32, u32) {
    let long_edge = if resolution.trim().eq_ignore_ascii_case("1080p") {
        1080
    } else {
        720
    };
    match (ratio.trim(), long_edge) {
        ("16:9", 1080) => (1920, 1080),
        ("1:1", 1080) => (1080, 1080),
        ("4:3", 1080) => (1440, 1080),
        ("3:4", 1080) => (1080, 1440),
        ("9:16", 1080) => (1080, 1920),
        ("16:9", _) => (1280, 720),
        ("1:1", _) => (720, 720),
        ("4:3", _) => (960, 720),
        ("3:4", _) => (720, 960),
        _ => (720, 1280),
    }
}

#[cfg(test)]
mod tests {
    use super::{
        create_project_inner, hidden_command, laplacian_variance, list_projects, load_project,
        natural_content_factor, probe_duration_seconds, resolve_candidate_times,
        resolve_trim_window, sanitize_id, save_project, srt_timestamp, target_size,
        ReplicationProjectCreateRequest, ReplicationProjectListRequest,
        ReplicationProjectLoadRequest, ReplicationProjectSaveRequest,
    };
    use image::{GrayImage, Luma};
    use serde_json::json;
    use std::path::Path;
    use uuid::Uuid;

    #[test]
    fn ids_and_ratios_are_normalized() {
        assert_eq!(sanitize_id("S 01/测试"), "S01");
        assert_eq!(target_size("9:16", "720p"), (720, 1280));
        assert_eq!(target_size("16:9", "720p"), (1280, 720));
        assert_eq!(target_size("9:16", "1080p"), (1080, 1920));
        assert_eq!(target_size("16:9", "1080p"), (1920, 1080));
    }

    #[test]
    fn sharp_edges_score_higher_than_flat_images() {
        let flat = GrayImage::from_pixel(8, 8, Luma([128]));
        let mut edge = flat.clone();
        for y in 0..8 {
            for x in 4..8 {
                edge.put_pixel(x, y, Luma([255]));
            }
        }
        assert!(laplacian_variance(&edge) > laplacian_variance(&flat));
    }

    #[test]
    fn transcript_time_uses_srt_format() {
        assert_eq!(srt_timestamp(0.0), "00:00:00,000");
        assert_eq!(srt_timestamp(65.432), "00:01:05,432");
    }

    #[test]
    fn model_keyframe_times_are_preferred_and_invalid_values_are_replaced() {
        assert_eq!(
            resolve_candidate_times(2.0, 8.0, &[2.4, 5.2, 7.6]),
            vec![2.4, 5.2, 3.08]
        );
        let resolved = resolve_candidate_times(2.0, 8.0, &[1.0, f64::NAN, 5.2]);
        assert_eq!(resolved.len(), 3);
        assert_eq!(resolved[0], 5.2);
        assert!(resolved.iter().all(|value| *value >= 2.0 && *value <= 8.0));
    }

    #[test]
    fn late_ui_like_keyframes_are_avoided() {
        let resolved = resolve_candidate_times(9.5, 12.0, &[11.5, 11.8, 11.9]);
        assert_eq!(resolved.len(), 3);
        assert!(resolved.iter().all(|value| *value <= 11.45));
        assert!(resolved.iter().any(|value| (*value - 10.625).abs() < 0.01));
    }

    #[test]
    fn trim_window_defaults_remove_platform_tail_and_reject_empty_video() {
        assert_eq!(resolve_trim_window(12.0, 0.0, 4.0).unwrap(), (0.0, 8.0));
        assert_eq!(resolve_trim_window(12.0, 1.5, 2.0).unwrap(), (1.5, 8.5));
        assert!(resolve_trim_window(4.0, 0.0, 4.0).is_err());
        assert!(resolve_trim_window(12.0, -1.0, 0.0).is_err());
    }

    #[test]
    fn flat_dark_interface_scores_below_varied_content() {
        let mut interface = GrayImage::from_pixel(64, 64, Luma([12]));
        for y in 26..34 {
            for x in 8..56 {
                interface.put_pixel(x, y, Luma([245]));
            }
        }
        let mut content = GrayImage::new(64, 64);
        for y in 0..64 {
            for x in 0..64 {
                content.put_pixel(x, y, Luma([((x * 17 + y * 29 + x * y) % 256) as u8]));
            }
        }
        assert!(natural_content_factor(&interface) < natural_content_factor(&content));
    }

    #[tokio::test]
    async fn project_manifest_can_be_saved_loaded_and_listed() {
        let base = std::env::temp_dir().join(format!(
            "guang-video-replication-test-{}",
            Uuid::new_v4().simple()
        ));
        let projects_dir = base.join("video-replication");
        let project_root = projects_dir.join("vr-test");
        tokio::fs::create_dir_all(&project_root).await.unwrap();
        let project = json!({
            "schemaVersion": 1,
            "id": "vr-test",
            "projectRoot": project_root,
            "sourceVideoPath": "source.mp4",
            "updatedAt": "2026-08-02T10:00:00Z"
        });
        save_project(ReplicationProjectSaveRequest {
            project_root: project_root.to_string_lossy().to_string(),
            project: project.clone(),
        })
        .await
        .unwrap();
        let loaded = load_project(ReplicationProjectLoadRequest {
            project_root: project_root.to_string_lossy().to_string(),
        })
        .await
        .unwrap();
        assert_eq!(
            loaded.get("id").and_then(|value| value.as_str()),
            Some("vr-test")
        );
        let listed = list_projects(ReplicationProjectListRequest {
            output_dir: base.to_string_lossy().to_string(),
        })
        .await
        .unwrap();
        assert_eq!(listed.len(), 1);
        tokio::fs::remove_dir_all(&base).await.unwrap();
    }

    #[tokio::test]
    async fn project_creation_upload_source_is_physically_trimmed() {
        let base =
            std::env::temp_dir().join(format!("guang-video-trim-test-{}", Uuid::new_v4().simple()));
        tokio::fs::create_dir_all(&base).await.unwrap();
        let source = base.join("source.mp4");
        let product = base.join("product.png");
        GrayImage::from_pixel(16, 16, Luma([180]))
            .save(&product)
            .unwrap();
        let status = hidden_command("ffmpeg")
            .arg("-y")
            .args(["-f", "lavfi", "-i", "color=c=blue:s=320x240:d=6"])
            .args(["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"])
            .args(["-shortest", "-c:v", "libx264", "-c:a", "aac"])
            .arg(&source)
            .status()
            .await
            .unwrap();
        assert!(status.success());
        let created = create_project_inner(ReplicationProjectCreateRequest {
            output_dir: base.to_string_lossy().to_string(),
            source_video_path: source.to_string_lossy().to_string(),
            product_image_paths: vec![product.to_string_lossy().to_string()],
            trim_start_seconds: 1.0,
            trim_end_seconds: 2.0,
        })
        .await
        .unwrap();
        let relay_duration = probe_duration_seconds(Path::new(&created.relay_source_path))
            .await
            .unwrap();
        assert!((created.analysis_duration_seconds - 3.0).abs() < 0.05);
        assert!((relay_duration - 3.0).abs() < 0.15);
        let _ = tokio::fs::remove_dir_all(&base).await;
    }
}

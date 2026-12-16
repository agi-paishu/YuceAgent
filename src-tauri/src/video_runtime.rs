use anyhow::{anyhow, Context, Result};
use base64::Engine;
use chrono::Local;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{atomic::Ordering, Arc};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

use crate::engine::{JobControl, JobRegistry};
use crate::process_utils::hidden_command;
use crate::providers::image_inputs::resolve_request_images_with_debug;

const INLINE_COMPRESS_THRESHOLD_BYTES: u64 = 13 * 1024 * 1024;
const INLINE_TARGET_BYTES: u64 = 12 * 1024 * 1024;
const INLINE_HARD_LIMIT_BYTES: u64 = 14 * 1024 * 1024;
const VIDEO_RETRY_ATTEMPTS: usize = 10;
const VIDEO_RETRY_DELAY_SECS: u64 = 2;
const VIDEO_RETRYABLE_STATUS_CODES: [u16; 10] = [408, 429, 500, 502, 503, 504, 520, 521, 522, 524];

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoAnalyzeRequest {
    pub request_id: String,
    pub endpoint: String,
    pub api_key: String,
    pub text_model: String,
    pub prompt: String,
    pub product_image_paths: Option<Vec<String>>,
    pub reference_image_paths: Option<Vec<String>>,
    pub video_file_path: Option<String>,
    pub video_file_name: Option<String>,
    pub video_bytes: Option<Vec<u8>>,
    pub video_url: Option<String>,
    pub video_transport: Option<String>,
    #[allow(dead_code)]
    pub mime_type: Option<String>,
    pub max_tokens: Option<usize>,
    pub temperature: Option<f32>,
    pub timeout_ms: Option<u64>,
    pub response_schema_mode: Option<String>,
}

fn inline_part_from_data_url(data_url: &str) -> Option<Value> {
    let (header, data) = data_url.split_once(";base64,")?;
    let mime_type = header.strip_prefix("data:")?;
    Some(json!({
      "inline_data": {
        "mime_type": mime_type,
        "data": data
      }
    }))
}

fn image_parts_from_data_urls(title: &str, data_urls: &[String]) -> Vec<Value> {
    if data_urls.is_empty() {
        return Vec::new();
    }
    let mut parts = vec![json!({
      "text": format!("【{}】以下图片是用户上传的目标资产参考，请按提示词中的资产使用规则理解。", title)
    })];
    for data_url in data_urls {
        if let Some(part) = inline_part_from_data_url(data_url) {
            parts.push(part);
        }
    }
    parts
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoAnalyzeResponse {
    pub request_id: String,
    pub text: String,
    pub input_size: u64,
    pub uploaded_size: u64,
    pub compressed: bool,
    pub video_path: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoFrameSegmentRequest {
    pub id: String,
    pub start_time: String,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoFrameExtractRequest {
    pub request_id: String,
    pub video_path: String,
    pub segments: Vec<VideoFrameSegmentRequest>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoFrameItem {
    pub id: String,
    pub file_path: String,
    pub file_name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoFrameExtractResponse {
    pub request_id: String,
    pub frames: Vec<VideoFrameItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoAnalyzeDebugEvent {
    pub request_id: String,
    pub line: String,
}

pub async fn run_video_analysis(
    app: AppHandle,
    state: State<'_, JobRegistry>,
    request: VideoAnalyzeRequest,
) -> Result<VideoAnalyzeResponse, String> {
    let request_id = request.request_id.clone();
    let job_control = Arc::new(JobControl {
        cancel: std::sync::atomic::AtomicBool::new(false),
        notify: tokio::sync::Notify::new(),
        canceled_items: tokio::sync::Mutex::new(HashSet::new()),
        debug_tx: None,
    });
    state
        .inner
        .lock()
        .await
        .insert(request_id.clone(), job_control.clone());
    let result = run_video_analysis_inner(app, request, job_control).await;
    state.inner.lock().await.remove(&request_id);
    result.map_err(|error| error.to_string())
}

pub async fn cancel_video_analysis(
    state: State<'_, JobRegistry>,
    request_id: String,
) -> Result<(), String> {
    if let Some(job) = state.inner.lock().await.get(&request_id).cloned() {
        job.cancel.store(true, Ordering::Relaxed);
        job.notify.notify_waiters();
    }
    Ok(())
}

pub async fn extract_video_segment_frames(
    request: VideoFrameExtractRequest,
) -> Result<VideoFrameExtractResponse, String> {
    extract_video_segment_frames_inner(request)
        .await
        .map_err(|error| error.to_string())
}

fn emit_video_debug(app: &AppHandle, request_id: &str, line: impl Into<String>) {
    let _ = app.emit(
        "video-analysis://debug",
        VideoAnalyzeDebugEvent {
            request_id: request_id.to_string(),
            line: line.into(),
        },
    );
}

fn redact_debug_text(text: &str) -> String {
    let mut output = text.to_string();
    if let Some(index) = output.find("?key=") {
        let end = output[index + 5..]
            .find(|ch: char| ch == '&' || ch.is_whitespace() || ch == '"' || ch == '\'')
            .map(|offset| index + 5 + offset)
            .unwrap_or(output.len());
        output.replace_range(index + 5..end, "***");
    }
    output
}

fn compact_debug_body(text: &str, max_len: usize) -> String {
    let redacted = redact_debug_text(text)
        .replace('\n', "\\n")
        .replace('\r', "\\r");
    if redacted.chars().count() <= max_len {
        redacted
    } else {
        let preview: String = redacted.chars().take(max_len).collect();
        format!("{}... [truncated]", preview)
    }
}

fn summarize_video_request_body(body: &Value) -> String {
    let generation_config = body
        .get("generationConfig")
        .cloned()
        .unwrap_or_else(|| json!({}));
    let parts = body
        .get("contents")
        .and_then(|contents| contents.as_array())
        .and_then(|contents| contents.first())
        .and_then(|content| content.get("parts"))
        .and_then(|parts| parts.as_array())
        .cloned()
        .unwrap_or_default();

    let part_summary = parts
        .iter()
        .enumerate()
        .map(|(index, part)| {
            if let Some(text) = part.get("text").and_then(|value| value.as_str()) {
                return format!("part{}=text(chars={})", index + 1, text.chars().count());
            }
            if let Some(inline) = part.get("inline_data") {
                let mime = inline
                    .get("mime_type")
                    .and_then(|value| value.as_str())
                    .unwrap_or("-");
                let data_chars = inline
                    .get("data")
                    .and_then(|value| value.as_str())
                    .map(|value| value.len())
                    .unwrap_or(0);
                return format!(
                    "part{}=inline_data(mime={},base64Chars={})",
                    index + 1,
                    mime,
                    data_chars
                );
            }
            format!("part{}=unknown", index + 1)
        })
        .collect::<Vec<_>>()
        .join(", ");

    format!(
        "generationConfig={} parts=[{}]",
        compact_debug_body(&generation_config.to_string(), 4000),
        part_summary
    )
}

fn ensure_video_not_canceled(job_control: &JobControl) -> Result<()> {
    if job_control.cancel.load(Ordering::Relaxed) {
        return Err(anyhow!("video analysis canceled"));
    }
    Ok(())
}

async fn sleep_video_retry_delay(job_control: &JobControl) -> Result<()> {
    for _ in 0..(VIDEO_RETRY_DELAY_SECS * 10) {
        ensure_video_not_canceled(job_control)?;
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    Ok(())
}

async fn run_video_analysis_inner(
    app: AppHandle,
    request: VideoAnalyzeRequest,
    job_control: Arc<JobControl>,
) -> Result<VideoAnalyzeResponse> {
    ensure_video_not_canceled(&job_control)?;
    emit_video_debug(
        &app,
        &request.request_id,
        format!(
            "analysis-start model={} fileName={} hasPath={} inlineBytes={}",
            request.text_model,
            request
                .video_file_name
                .clone()
                .unwrap_or_else(|| "-".to_string()),
            request.video_file_path.is_some(),
            request
                .video_bytes
                .as_ref()
                .map(|bytes| bytes.len())
                .unwrap_or(0)
        ),
    );
    let source_path = resolve_video_source(&request).await?;
    ensure_video_not_canceled(&job_control)?;
    let input_size = tokio::fs::metadata(&source_path).await?.len();
    emit_video_debug(
        &app,
        &request.request_id,
        format!(
            "source-ready path={} bytes={}",
            source_path.to_string_lossy(),
            input_size
        ),
    );
    let prepared_path = prepare_inline_video(&source_path, &request.request_id).await?;
    ensure_video_not_canceled(&job_control)?;
    let uploaded_size = tokio::fs::metadata(&prepared_path).await?.len();
    emit_video_debug(
        &app,
        &request.request_id,
        format!(
            "inline-video-ready path={} inputBytes={} uploadBytes={} compressed={}",
            prepared_path.to_string_lossy(),
            input_size,
            uploaded_size,
            prepared_path != source_path
        ),
    );
    if uploaded_size > INLINE_HARD_LIMIT_BYTES {
        return Err(anyhow!(
            "视频压缩后仍超过 inline 安全限制: {}MB",
            uploaded_size / 1024 / 1024
        ));
    }

    let bytes = tokio::fs::read(&prepared_path).await?;
    ensure_video_not_canceled(&job_control)?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    let product_image_paths = request.product_image_paths.clone().unwrap_or_default();
    let reference_image_paths = request.reference_image_paths.clone().unwrap_or_default();
    let product_images = resolve_request_images_with_debug(
        &[],
        &product_image_paths,
        "fixed",
        "产品图",
        Some(&job_control),
        &request.request_id,
        "video-product",
    )?;
    let reference_images = resolve_request_images_with_debug(
        &[],
        &reference_image_paths,
        "fixed",
        "人物/场景参考图",
        Some(&job_control),
        &request.request_id,
        "video-reference",
    )?;
    let remote_interactions_url = request.video_url.as_deref().filter(|url| {
        request.endpoint.contains("/interactions")
            && request.video_transport.as_deref() != Some("inline")
            && url.starts_with("https://")
    });
    let request_url = if remote_interactions_url.is_some() {
        let trimmed = request.endpoint.trim();
        if trimmed.contains('?') {
            trimmed.to_string()
        } else {
            format!(
                "{}?key={}",
                trimmed.trim_end_matches('/'),
                urlencoding::encode(&request.api_key)
            )
        }
    } else {
        normalize_gemini_endpoint(&request.endpoint, &request.text_model, &request.api_key)
    };
    emit_video_debug(
        &app,
        &request.request_id,
        format!(
            "request-build url={} promptChars={} base64Chars={} productImages={} referenceImages={} maxTokens={} temperature={} schemaMode={}",
            redact_debug_text(&request_url),
            request.prompt.chars().count(),
            encoded.len(),
            product_images.len(),
            reference_images.len(),
            request.max_tokens.unwrap_or(8000),
            request.temperature.unwrap_or(0.2),
            request
                .response_schema_mode
                .clone()
                .unwrap_or_else(|| "video_analysis".to_string())
        ),
    );
    if let Some(video_url) = remote_interactions_url {
        let mut input = vec![
            json!({ "type": "video", "uri": video_url, "mime_type": "video/mp4" }),
            json!({ "type": "text", "text": format!("{}\n\n【视频输入说明】请直接理解OSS公开视频的连续画面与声音，并输出严格JSON。", request.prompt) }),
        ];
        for data_url in product_images.iter().chain(reference_images.iter()) {
            if let Some((header, data)) = data_url.split_once(";base64,") {
                if let Some(mime) = header.strip_prefix("data:") {
                    input.push(json!({ "type": "image", "data": data, "mime_type": mime }));
                }
            }
        }
        let body = json!({
          "model": request.text_model,
          "input": input,
          "generation_config": {
            "temperature": request.temperature.unwrap_or(0.2),
            "max_output_tokens": request.max_tokens.unwrap_or(8000)
          }
        });
        let timeout =
            Duration::from_millis(request.timeout_ms.unwrap_or(600_000).clamp(30_000, 900_000));
        let client = Client::builder().timeout(timeout).build()?;
        let value = post_json(
            &app,
            &request.request_id,
            &client,
            &request_url,
            &body,
            &job_control,
        )
        .await?;
        let text = extract_gemini_text(&value);
        if text.trim().is_empty() {
            return Err(anyhow!("模型未返回视频拆解内容"));
        }
        return Ok(VideoAnalyzeResponse {
            request_id: request.request_id,
            text,
            input_size,
            uploaded_size,
            compressed: prepared_path != source_path,
            video_path: prepared_path.to_string_lossy().to_string(),
        });
    }

    let mut parts = vec![
        json!({
          "text": format!(
            "{}\n\n【视频输入说明】当前视频因中转不支持 Gemini Files API，已在本地压缩到 inline 安全大小后上传。请按原视频连续内容理解画面、字幕、口播、转场、节奏和时间线，不要把它当作静态图片。",
            request.prompt
          )
        }),
        json!({
          "inline_data": {
            "mime_type": "video/mp4",
            "data": encoded
          }
        }),
    ];
    parts.extend(image_parts_from_data_urls(
        "产品图：目标产品/商品真实来源",
        &product_images,
    ));
    parts.extend(image_parts_from_data_urls(
        "人物/场景/风格参考图：目标人物、背景、风格或品牌资产来源",
        &reference_images,
    ));

    let mut generation_config = json!({
      "temperature": request.temperature.unwrap_or(0.2),
      "maxOutputTokens": request.max_tokens.unwrap_or(8000)
    });
    if request
        .response_schema_mode
        .as_deref()
        .unwrap_or("video_analysis")
        == "video_analysis"
    {
        generation_config["responseFormat"] = json!({
          "text": {
            "mimeType": "application/json",
            "schema": video_analysis_response_schema()
          }
        });
    }
    let body = json!({
      "contents": [{
        "role": "user",
        "parts": parts
      }],
      "generationConfig": generation_config
    });

    let timeout =
        Duration::from_millis(request.timeout_ms.unwrap_or(600_000).clamp(30_000, 900_000));
    let client = Client::builder().timeout(timeout).build()?;
    let value = post_json(
        &app,
        &request.request_id,
        &client,
        &request_url,
        &body,
        &job_control,
    )
    .await?;
    ensure_video_not_canceled(&job_control)?;
    let text = extract_gemini_text(&value);
    if text.trim().is_empty() {
        emit_video_debug(&app, &request.request_id, "response-parse-empty-text");
        return Err(anyhow!("模型未返回视频拆解内容"));
    }
    emit_video_debug(
        &app,
        &request.request_id,
        format!("response-parse-ok textChars={}", text.chars().count()),
    );

    Ok(VideoAnalyzeResponse {
        request_id: request.request_id,
        text,
        input_size,
        uploaded_size,
        compressed: prepared_path != source_path,
        video_path: prepared_path.to_string_lossy().to_string(),
    })
}

fn string_schema(description: &str) -> Value {
    json!({
      "type": "string",
      "description": description
    })
}

fn video_analysis_response_schema() -> Value {
    json!({
      "type": "object",
      "description": "电商短视频精简拆解结果。只输出可用于脚本复刻的核心结构，不输出高光截图字段。",
      "additionalProperties": false,
      "propertyOrdering": [
        "video_summary",
        "target_audience",
        "selected_analysis_options",
        "frame_interval_seconds",
        "breakdown_strategy",
        "segment_count",
        "global_analysis",
        "timeline"
      ],
      "required": ["video_summary", "segment_count", "global_analysis", "timeline"],
      "properties": {
        "video_summary": string_schema("整条视频的简短概括。"),
        "target_audience": string_schema("推断的目标观看人群，没有则返回空字符串。"),
        "selected_analysis_options": {
          "type": "array",
          "description": "本次实际拆解的分析项 ID。",
          "items": { "type": "string" },
          "maxItems": 12
        },
        "frame_interval_seconds": string_schema("smart 或用户选择的固定拆解间隔。"),
        "breakdown_strategy": string_schema("说明本次是智能拆解还是固定间隔拆解。"),
        "segment_count": {
          "type": "integer",
          "description": "timeline 的片段数量。",
          "minimum": 1,
          "maximum": 12
        },
        "global_analysis": {
          "type": "object",
          "description": "整条视频级总结，只写全局结构，不重复片段细节。",
          "additionalProperties": false,
          "propertyOrdering": [
            "video_summary",
            "target_audience",
            "hook",
            "hookScore",
            "selling",
            "rhythm",
            "conversion",
            "viral",
            "formula",
            "script_generation_brief"
          ],
          "required": ["video_summary", "hook", "selling", "rhythm", "conversion", "formula", "script_generation_brief"],
          "properties": {
            "video_summary": string_schema("整条视频讲了什么、面向谁、最终想让用户做什么。"),
            "target_audience": string_schema("目标人群，没有明确则返回空字符串。"),
            "hook": {
              "type": "object",
              "description": "开头钩子分析。",
              "additionalProperties": false,
              "required": ["content", "type", "evidence"],
              "properties": {
                "content": string_schema("前三秒吸引用户的核心方式。"),
                "type": string_schema("钩子类型，例如痛点、悬念、反差、利益点。"),
                "evidence": string_schema("判断依据，简短说明。")
              }
            },
            "hookScore": {
              "type": "object",
              "description": "钩子评分。",
              "additionalProperties": false,
              "required": ["score", "reason"],
              "properties": {
                "score": { "type": "integer", "minimum": 0, "maximum": 10, "description": "0 到 10 分。" },
                "reason": string_schema("评分原因。")
              }
            },
            "selling": {
              "type": "array",
              "description": "整条视频的卖点推进步骤。",
              "items": { "type": "string" },
              "maxItems": 8
            },
            "rhythm": string_schema("整条视频节奏结构。"),
            "conversion": string_schema("整条视频转化路径。"),
            "viral": {
              "type": "array",
              "description": "容易传播、互动或收藏的原因。",
              "items": { "type": "string" },
              "maxItems": 8
            },
            "formula": string_schema("整条视频内容公式。"),
            "script_generation_brief": {
              "type": "object",
              "description": "给后续脚本生成使用的复刻摘要。",
              "additionalProperties": false,
              "required": ["replicable_structure", "shot_count_suggestion", "rhythm_rule", "do_not_copy"],
              "properties": {
                "replicable_structure": string_schema("可复刻的视频结构。"),
                "shot_count_suggestion": { "type": "integer", "minimum": 1, "maximum": 15, "description": "建议镜头数量。" },
                "rhythm_rule": string_schema("可复刻的节奏规则。"),
                "do_not_copy": {
                  "type": "array",
                  "description": "不能复制的元素。",
                  "items": { "type": "string" },
                  "maxItems": 10
                }
              }
            }
          }
        },
        "timeline": {
          "type": "array",
          "description": "按时间顺序排列的视频片段拆解。",
          "minItems": 1,
          "maxItems": 12,
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": ["segment_index", "start_time", "end_time", "segment_reason", "purpose", "segment_analysis"],
            "properties": {
              "segment_index": { "type": "integer", "minimum": 1, "maximum": 99, "description": "片段序号。" },
              "start_time": string_schema("片段开始时间，格式建议 00:00 或 00:00.0。"),
              "end_time": string_schema("片段结束时间，格式建议 00:03 或 00:03.0。"),
              "segment_reason": string_schema("为什么这个时间段独立成片段。"),
              "purpose": string_schema("该片段在视频中的作用，例如钩子、展示、证明、促单。"),
              "segment_analysis": {
                "type": "object",
                "additionalProperties": false,
                "required": ["visual", "camera", "composition", "subtitle", "screenText", "emotion", "selling", "conversion"],
                "properties": {
                  "visual": string_schema("当前片段画面内容，只写画面发生了什么。"),
                  "camera": string_schema("当前片段景别和运镜。"),
                  "composition": string_schema("当前片段构图方式。"),
                  "subtitle": string_schema("语音字幕、口播或旁白内容；不要写画面大字。没有则空字符串。"),
                  "screenText": string_schema("画面中的非语音字幕文字，例如大字报、贴纸、价格、卖点标签、按钮文案。没有则空字符串。"),
                  "emotion": string_schema("当前片段情绪表达。"),
                  "selling": string_schema("当前片段承载的卖点逻辑。"),
                  "conversion": string_schema("当前片段转化动作，没有则空字符串。")
                }
              }
            }
          }
        }
      }
    })
}

async fn extract_video_segment_frames_inner(
    request: VideoFrameExtractRequest,
) -> Result<VideoFrameExtractResponse> {
    let video_path = PathBuf::from(&request.video_path);
    if !video_path.is_file() {
        return Err(anyhow!("视频文件不存在，无法生成片段预览"));
    }

    let dir = std::env::temp_dir()
        .join("guanghe_video_frames")
        .join(sanitize_filename(&request.request_id));
    tokio::fs::create_dir_all(&dir).await?;

    let mut frames = Vec::new();
    for (index, segment) in request.segments.iter().enumerate() {
        let second = parse_time_to_seconds(&segment.start_time).unwrap_or(index as f64);
        let safe_label = sanitize_filename(
            segment
                .label
                .as_deref()
                .filter(|value| !value.trim().is_empty())
                .unwrap_or(&segment.id),
        );
        let file_name = format!("{}-{:03}.jpg", safe_label, index + 1);
        let output_path = dir.join(&file_name);
        extract_single_frame(&video_path, &output_path, second).await?;
        frames.push(VideoFrameItem {
            id: segment.id.clone(),
            file_path: output_path.to_string_lossy().to_string(),
            file_name,
        });
    }

    Ok(VideoFrameExtractResponse {
        request_id: request.request_id,
        frames,
    })
}

async fn resolve_video_source(request: &VideoAnalyzeRequest) -> Result<PathBuf> {
    if let Some(path) = request
        .video_file_path
        .as_ref()
        .filter(|path| !path.trim().is_empty())
    {
        let path = PathBuf::from(path);
        if path.is_file() {
            return Ok(path);
        }
    }

    let bytes = request
        .video_bytes
        .as_ref()
        .filter(|bytes| !bytes.is_empty())
        .ok_or_else(|| anyhow!("缺少视频文件"))?;
    let file_name = request.video_file_name.as_deref().unwrap_or("input.mp4");
    let ext = Path::new(file_name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("mp4");
    let dir = std::env::temp_dir()
        .join("guanghe_video_inputs")
        .join(sanitize_filename(&request.request_id));
    tokio::fs::create_dir_all(&dir).await?;
    let path = dir.join(format!("source.{}", sanitize_filename(ext)));
    tokio::fs::write(&path, bytes).await?;
    Ok(path)
}

async fn prepare_inline_video(source_path: &Path, request_id: &str) -> Result<PathBuf> {
    let source_size = tokio::fs::metadata(source_path).await?.len();
    if source_size <= INLINE_COMPRESS_THRESHOLD_BYTES {
        return Ok(source_path.to_path_buf());
    }

    let duration = probe_duration_seconds(source_path)
        .await
        .unwrap_or(60.0)
        .max(1.0);
    let dir = std::env::temp_dir()
        .join("guanghe_video_inline")
        .join(sanitize_filename(request_id));
    tokio::fs::create_dir_all(&dir).await?;

    let plans = [
        (1280u32, 0.95f64, 64_000u64),
        (960u32, 0.82f64, 48_000u64),
        (720u32, 0.68f64, 40_000u64),
    ];

    let mut last_error = String::new();
    for (index, (max_width, size_factor, audio_bitrate)) in plans.iter().enumerate() {
        let output_path = dir.join(format!(
            "inline-{}-{}.mp4",
            Local::now().format("%Y%m%d%H%M%S"),
            index + 1
        ));
        let target_bits = (INLINE_TARGET_BYTES as f64 * size_factor * 8.0) as u64;
        let total_bitrate = ((target_bits as f64 / duration) as u64).max(180_000);
        let video_bitrate = total_bitrate.saturating_sub(*audio_bitrate).max(140_000);
        match compress_video(
            source_path,
            &output_path,
            *max_width,
            video_bitrate,
            *audio_bitrate,
        )
        .await
        {
            Ok(()) => {
                let size = tokio::fs::metadata(&output_path).await?.len();
                if size <= INLINE_HARD_LIMIT_BYTES {
                    return Ok(output_path);
                }
                last_error = format!("压缩输出仍过大: {} bytes", size);
            }
            Err(error) => {
                last_error = error.to_string();
            }
        }
    }

    Err(anyhow!("视频自动压缩失败: {}", last_error))
}

async fn extract_single_frame(video_path: &Path, output_path: &Path, second: f64) -> Result<()> {
    let timestamp = format!("{:.3}", second.max(0.0));
    let status = hidden_command("ffmpeg")
        .arg("-y")
        .args(["-ss", &timestamp])
        .arg("-i")
        .arg(video_path)
        .args(["-frames:v", "1"])
        .args(["-vf", "scale='min(640,iw)':-2"])
        .args(["-q:v", "3"])
        .arg(output_path)
        .status()
        .await
        .context("内置FFmpeg视频抽帧组件缺失或损坏")?;
    if !status.success() {
        return Err(anyhow!("ffmpeg 抽帧失败"));
    }
    Ok(())
}

fn parse_time_to_seconds(input: &str) -> Option<f64> {
    let normalized = input
        .trim()
        .replace('秒', "")
        .replace('s', "")
        .replace('S', "");
    if normalized.is_empty() {
        return None;
    }
    if let Ok(value) = normalized.parse::<f64>() {
        return Some(value);
    }

    let parts = normalized
        .split(':')
        .filter_map(|part| part.trim().parse::<f64>().ok())
        .collect::<Vec<_>>();
    match parts.as_slice() {
        [seconds] => Some(*seconds),
        [minutes, seconds] => Some(minutes * 60.0 + seconds),
        [hours, minutes, seconds] => Some(hours * 3600.0 + minutes * 60.0 + seconds),
        _ => None,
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
        return Err(anyhow!(
            "ffprobe 失败: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    String::from_utf8_lossy(&output.stdout)
        .trim()
        .parse::<f64>()
        .context("解析视频时长失败")
}

async fn compress_video(
    source_path: &Path,
    output_path: &Path,
    max_width: u32,
    video_bitrate: u64,
    audio_bitrate: u64,
) -> Result<()> {
    let scale = format!("scale='min({},iw)':-2", max_width);
    let status = hidden_command("ffmpeg")
        .arg("-y")
        .arg("-i")
        .arg(source_path)
        .args(["-map", "0:v:0", "-map", "0:a?"])
        .args(["-vf", &scale])
        .args([
            "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
        ])
        .args(["-b:v", &video_bitrate.to_string()])
        .args(["-maxrate", &video_bitrate.to_string()])
        .args(["-bufsize", &(video_bitrate * 2).to_string()])
        .args([
            "-c:a",
            "aac",
            "-b:a",
            &audio_bitrate.to_string(),
            "-ac",
            "1",
        ])
        .args(["-movflags", "+faststart"])
        .arg(output_path)
        .status()
        .await
        .context("内置FFmpeg视频压缩组件缺失或损坏")?;
    if !status.success() {
        return Err(anyhow!("ffmpeg 压缩失败"));
    }
    Ok(())
}

fn normalize_gemini_endpoint(endpoint: &str, model: &str, api_key: &str) -> String {
    let trimmed = endpoint.trim().trim_end_matches('/');
    if trimmed.contains(":generateContent") {
        if trimmed.contains('?') {
            trimmed.to_string()
        } else {
            format!("{}?key={}", trimmed, urlencoding::encode(api_key))
        }
    } else {
        let base = if trimmed.ends_with("/v1beta") {
            trimmed.to_string()
        } else {
            format!("{}/v1beta", trimmed)
        };
        format!(
            "{}/models/{}:generateContent?key={}",
            base,
            model,
            urlencoding::encode(api_key)
        )
    }
}

async fn post_json(
    app: &AppHandle,
    request_id: &str,
    client: &Client,
    url: &str,
    body: &Value,
    job_control: &Arc<JobControl>,
) -> Result<Value> {
    let mut last_error = String::new();
    let redacted_url = redact_debug_text(url);
    emit_video_debug(
        app,
        request_id,
        format!(
            "api-request-body-summary {}",
            summarize_video_request_body(body)
        ),
    );
    for attempt in 1..=VIDEO_RETRY_ATTEMPTS {
        ensure_video_not_canceled(job_control)?;
        emit_video_debug(
            app,
            request_id,
            format!(
                "api-attempt-start attempt={}/{} url={}",
                attempt, VIDEO_RETRY_ATTEMPTS, redacted_url
            ),
        );
        emit_video_debug(
            app,
            request_id,
            format!(
                "api-request-sent-awaiting-response attempt={}/{}",
                attempt, VIDEO_RETRY_ATTEMPTS
            ),
        );
        let client_for_request = client.clone();
        let url_for_request = url.to_string();
        let body_for_request = body.clone();
        let handle = tokio::spawn(async move {
            client_for_request
                .post(url_for_request)
                .json(&body_for_request)
                .send()
                .await
                .map_err(|error| error.to_string())
        });
        let mut waited_seconds = 0u64;
        let response_result = loop {
            if job_control.cancel.load(Ordering::Relaxed) {
                handle.abort();
                emit_video_debug(
                    app,
                    request_id,
                    format!(
                        "api-request-canceled attempt={}/{}",
                        attempt, VIDEO_RETRY_ATTEMPTS
                    ),
                );
                break Err("video analysis canceled".to_string());
            }
            if handle.is_finished() {
                break match handle.await {
                    Ok(result) => result,
                    Err(error) => Err(format!("request task failed: {}", error)),
                };
            }
            tokio::time::sleep(Duration::from_secs(1)).await;
            waited_seconds += 1;
            if waited_seconds % 10 == 0 {
                emit_video_debug(
                    app,
                    request_id,
                    format!(
                        "api-awaiting-response attempt={}/{} elapsedSeconds={}",
                        attempt, VIDEO_RETRY_ATTEMPTS, waited_seconds
                    ),
                );
            }
        };
        match response_result {
            Ok(response) => {
                let status = response.status().as_u16();
                let content_type = response
                    .headers()
                    .get("content-type")
                    .and_then(|value| value.to_str().ok())
                    .unwrap_or("-")
                    .to_string();
                let content_length = response
                    .headers()
                    .get("content-length")
                    .and_then(|value| value.to_str().ok())
                    .unwrap_or("-")
                    .to_string();
                emit_video_debug(
                    app,
                    request_id,
                    format!(
          "api-response-headers attempt={}/{} status={} contentType={} contentLength={}",
          attempt,
          VIDEO_RETRY_ATTEMPTS,
          status,
          content_type,
          content_length
        ),
                );
                let text = response.text().await.unwrap_or_default();
                let body_preview = compact_debug_body(&text, 20000);
                emit_video_debug(
                    app,
                    request_id,
                    format!(
                        "api-response attempt={}/{} status={} body={}",
                        attempt, VIDEO_RETRY_ATTEMPTS, status, body_preview
                    ),
                );
                if (200..300).contains(&status) {
                    match serde_json::from_str(&text) {
                        Ok(value) => {
                            emit_video_debug(
                                app,
                                request_id,
                                format!(
                                    "api-response-json-parse-ok attempt={}/{} responseChars={}",
                                    attempt,
                                    VIDEO_RETRY_ATTEMPTS,
                                    text.chars().count()
                                ),
                            );
                            return Ok(value);
                        }
                        Err(error) => {
                            emit_video_debug(
                                app,
                                request_id,
                                format!(
                                    "api-response-json-parse-failed attempt={}/{} error={} body={}",
                                    attempt,
                                    VIDEO_RETRY_ATTEMPTS,
                                    error,
                                    compact_debug_body(&text, 20000)
                                ),
                            );
                            return Err(anyhow!("视频拆解接口返回非 JSON: {}", error));
                        }
                    }
                }
                last_error = format!(
                    "视频拆解接口错误 {}: {}",
                    status,
                    compact_debug_body(&text, 20000)
                );
                if VIDEO_RETRYABLE_STATUS_CODES.contains(&status) && attempt < VIDEO_RETRY_ATTEMPTS
                {
                    emit_video_debug(
                        app,
                        request_id,
                        format!(
                            "api-retry-sleep attempt={}/{} status={} delaySeconds={}",
                            attempt, VIDEO_RETRY_ATTEMPTS, status, VIDEO_RETRY_DELAY_SECS
                        ),
                    );
                    sleep_video_retry_delay(job_control).await?;
                    continue;
                }
                return Err(anyhow!(last_error));
            }
            Err(error) => {
                last_error = format!("视频拆解请求发送失败: {}", compact_debug_body(&error, 4000));
                emit_video_debug(
                    app,
                    request_id,
                    format!(
                        "api-network-error attempt={}/{} error={}",
                        attempt,
                        VIDEO_RETRY_ATTEMPTS,
                        compact_debug_body(&error, 4000)
                    ),
                );
                if attempt < VIDEO_RETRY_ATTEMPTS {
                    emit_video_debug(
                        app,
                        request_id,
                        format!(
                            "api-retry-sleep attempt={}/{} delaySeconds={}",
                            attempt, VIDEO_RETRY_ATTEMPTS, VIDEO_RETRY_DELAY_SECS
                        ),
                    );
                    sleep_video_retry_delay(job_control).await?;
                    continue;
                }
            }
        }
    }
    Err(anyhow!(last_error))
}

fn extract_gemini_text(data: &Value) -> String {
    let candidate_text = data
        .get("candidates")
        .and_then(|value| value.as_array())
        .and_then(|candidates| candidates.first())
        .and_then(|candidate| candidate.get("content"))
        .and_then(|content| content.get("parts"))
        .and_then(|parts| parts.as_array())
        .map(|parts| {
            parts
                .iter()
                .filter_map(|part| part.get("text").and_then(|value| value.as_str()))
                .collect::<Vec<_>>()
                .join("\n")
        })
        .unwrap_or_default();
    if !candidate_text.trim().is_empty() {
        return candidate_text;
    }

    if let Some(text) = data.get("output_text").and_then(Value::as_str) {
        return text.to_string();
    }

    let mut parts = Vec::new();
    for collection in ["outputs", "output", "steps"] {
        if let Some(items) = data.get(collection).and_then(Value::as_array) {
            for item in items {
                collect_interaction_text(item, &mut parts);
            }
        }
    }
    parts.join("\n")
}

fn collect_interaction_text(value: &Value, output: &mut Vec<String>) {
    match value {
        Value::Object(object) => {
            if let Some(text) = object.get("text").and_then(Value::as_str) {
                if !text.trim().is_empty() {
                    output.push(text.to_string());
                }
            }
            for key in ["content", "parts", "messages", "output"] {
                if let Some(child) = object.get(key) {
                    collect_interaction_text(child, output);
                }
            }
        }
        Value::Array(items) => {
            for item in items {
                collect_interaction_text(item, output);
            }
        }
        _ => {}
    }
}

fn sanitize_filename(name: &str) -> String {
    name.chars()
        .map(|ch| match ch {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            _ => ch,
        })
        .collect()
}

#[cfg(test)]
mod video_replication_response_tests {
    use super::extract_gemini_text;
    use serde_json::json;

    #[test]
    fn extracts_generate_content_and_interactions_text() {
        let generate_content = json!({
            "candidates": [{"content": {"parts": [{"text": "candidate"}]}}]
        });
        assert_eq!(extract_gemini_text(&generate_content), "candidate");

        let interactions = json!({
            "outputs": [{"content": [{"type": "text", "text": "interaction"}]}]
        });
        assert_eq!(extract_gemini_text(&interactions), "interaction");
    }
}

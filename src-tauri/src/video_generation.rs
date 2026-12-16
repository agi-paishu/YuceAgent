use futures::StreamExt;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::OnceLock,
    time::Duration,
};
use tauri::Manager;
use tokio::{io::AsyncWriteExt, sync::Mutex};
#[path = "video_generation/media_relay.rs"]
mod media_relay;
pub use media_relay::{check_video_relay, upload_video_relay, upload_video_relay_path};
const MAX_VIDEO_DOWNLOAD_BYTES: u64 = 2 * 1024 * 1024 * 1024;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoRelayUploadRequest {
    pub file_name: String,
    pub mime_type: String,
    pub data_base64: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoRelayPathUploadRequest {
    pub file_path: String,
    pub mime_type: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoRelayHealth {
    pub available: bool,
    pub status: u16,
    pub message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoRelayUploadResponse {
    pub hash: String,
    pub url: String,
    pub file_type: String,
    pub duplicate: bool,
    pub delete_url: Option<String>,
    pub verified: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoGenerationSubmitRequest {
    pub endpoint: String,
    pub api_key: String,
    pub api_id: String,
    pub params: Value,
    pub request_id: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoGenerationSubmitResponse {
    pub task_id: String,
    pub raw: Value,
}

#[derive(Clone)]
enum CachedVideoSubmit {
    InFlight,
    Complete(VideoGenerationSubmitResponse),
}

static VIDEO_SUBMIT_CACHE: OnceLock<Mutex<HashMap<String, CachedVideoSubmit>>> = OnceLock::new();

fn video_submit_cache() -> &'static Mutex<HashMap<String, CachedVideoSubmit>> {
    VIDEO_SUBMIT_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoGenerationQueryRequest {
    pub endpoint: String,
    pub api_key: String,
    pub task_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoResultDownloadRequest {
    pub video_url: String,
    pub output_dir: String,
    pub task_id: String,
    pub file_prefix: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoResultDownloadResponse {
    pub file_path: String,
    pub file_name: String,
    pub bytes_written: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaPreviewRequest {
    pub path: String,
}

pub fn allow_media_preview(
    app: &tauri::AppHandle,
    request: MediaPreviewRequest,
) -> Result<String, String> {
    let path_text = request.path.trim();
    if path_text.is_empty() {
        return Err("视频预览路径不能为空".to_string());
    }
    let canonical = std::fs::canonicalize(path_text)
        .map_err(|error| format!("视频文件不存在或无法读取：{error}"))?;
    let metadata =
        std::fs::metadata(&canonical).map_err(|error| format!("读取视频文件失败：{error}"))?;
    if !metadata.is_file() {
        return Err("视频预览路径不是文件".to_string());
    }
    let extension = canonical
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if !matches!(extension.as_str(), "mp4" | "webm" | "mov" | "m4v") {
        return Err(format!("不支持预览 .{extension} 文件"));
    }
    app.asset_protocol_scope()
        .allow_file(&canonical)
        .map_err(|error| format!("授权本地视频预览失败：{error}"))?;
    Ok(canonical.to_string_lossy().to_string())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeedanceAssetDetailRequest {
    pub endpoint: String,
    pub api_key: String,
    pub local_asset_id: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeedanceAssetDetail {
    pub local_asset_id: u64,
    pub asset_id: String,
    pub asset_name: String,
    pub asset_type: String,
    pub group_name: String,
    pub vendor_url: String,
    pub status: i64,
    pub vendor_status: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeedanceCloudGroupRequest {
    pub endpoint: String,
    pub api_key: String,
    pub group_id: String,
    pub project_name: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeedanceCloudGroup {
    pub id: String,
    pub name: String,
    pub description: String,
    pub group_type: String,
    pub project_name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeedanceCloudAssetListRequest {
    pub endpoint: String,
    pub api_key: String,
    pub group_id: String,
    pub project_name: Option<String>,
    pub page_size: Option<u16>,
    pub page_token: Option<String>,
    pub name: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeedanceCloudAsset {
    pub id: String,
    pub name: String,
    pub asset_type: String,
    pub status: String,
    pub url: String,
    pub created_time: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeedanceCloudAssetList {
    pub items: Vec<SeedanceCloudAsset>,
    pub total_count: u64,
    pub next_page_token: String,
}

fn http_client(timeout_secs: u64) -> Result<Client, String> {
    Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .map_err(|error| format!("创建网络客户端失败：{error}"))
}

fn submit_endpoint(endpoint: &str) -> Result<String, String> {
    let endpoint = endpoint.trim().trim_end_matches('/');
    if !endpoint.starts_with("https://") && !endpoint.starts_with("http://") {
        return Err("视频 API 端点必须是 HTTP/HTTPS 地址".to_string());
    }
    if endpoint.ends_with("submitTask") {
        Ok(endpoint.to_string())
    } else if endpoint.ends_with("joycreator/openApi") {
        Ok(format!("{endpoint}/submitTask"))
    } else {
        Ok(endpoint.to_string())
    }
}

fn query_endpoint(endpoint: &str) -> Result<String, String> {
    let submit = submit_endpoint(endpoint)?;
    if submit.ends_with("submitTask") {
        Ok(format!(
            "{}queryTasKResult",
            submit.trim_end_matches("submitTask")
        ))
    } else {
        Err("当前视频端点不是 Seedance submitTask 地址，无法自动推导查询接口".to_string())
    }
}

fn seedance_open_api_base(endpoint: &str) -> Result<String, String> {
    let endpoint = endpoint.trim().trim_end_matches('/');
    if !endpoint.starts_with("https://") && !endpoint.starts_with("http://") {
        return Err("视频 API 端点必须是 HTTP/HTTPS 地址".to_string());
    }
    if let Some(index) = endpoint.find("/joycreator/openApi") {
        return Ok(endpoint[..index + "/joycreator/openApi".len()].to_string());
    }
    Err("当前视频端点不包含 /joycreator/openApi，无法连接 Seedance 云端素材库".to_string())
}

fn seedance_v3_action_endpoint(endpoint: &str, action: &str) -> Result<reqwest::Url, String> {
    let endpoint = endpoint.trim();
    if endpoint.is_empty() {
        return Err("视频 API 端点未设置".to_string());
    }
    if endpoint.contains("/joycreator/openApi") {
        return Err("当前京东云 joycreator 端点未公开素材组合列表；云端分类读取需要配置支持 /api/v3 素材管理接口的 Seedance 端点".to_string());
    }
    let mut url =
        reqwest::Url::parse(endpoint).map_err(|error| format!("视频 API 端点格式无效：{error}"))?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("视频 API 端点必须是 HTTP/HTTPS 地址".to_string());
    }
    url.set_path("/api/v3/");
    url.set_query(Some(&format!("Action={action}&Version=2024-01-01")));
    Ok(url)
}

fn cloud_api_error(raw: &Value) -> Option<String> {
    raw.pointer("/error/message")
        .or_else(|| raw.pointer("/Error/Message"))
        .or_else(|| raw.get("message"))
        .and_then(Value::as_str)
        .map(str::to_string)
}

fn task_id_from_value(value: &Value) -> Option<String> {
    [
        value.get("genTaskId"),
        value.pointer("/result/genTaskId"),
        value.pointer("/result/result/genTaskId"),
        value.pointer("/data/genTaskId"),
        value.pointer("/data/id"),
        value.get("id"),
    ]
    .into_iter()
    .flatten()
    .find_map(|item| item.as_str().map(str::to_string))
}

pub async fn submit_video_generation(
    request: VideoGenerationSubmitRequest,
) -> Result<VideoGenerationSubmitResponse, String> {
    if request.api_key.trim().is_empty() {
        return Err("视频 API Key 未设置".to_string());
    }
    let supplied_request_id = request
        .request_id
        .as_deref()
        .map(str::trim)
        .filter(|value| {
            !value.is_empty()
                && value.len() <= 128
                && value
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
        })
        .map(str::to_string);
    let cache_key = supplied_request_id
        .as_ref()
        .map(|request_id| format!("{}\0{request_id}", request.endpoint.trim()));

    if let Some(key) = cache_key.as_ref() {
        let mut cache = video_submit_cache().lock().await;
        match cache.get(key) {
            Some(CachedVideoSubmit::Complete(response)) => return Ok(response.clone()),
            Some(CachedVideoSubmit::InFlight) => {
                return Err("相同视频任务正在提交，请勿重复操作".to_string())
            }
            None => {
                if cache.len() >= 200 {
                    cache.retain(|_, value| matches!(value, CachedVideoSubmit::InFlight));
                }
                cache.insert(key.clone(), CachedVideoSubmit::InFlight);
            }
        }
    }

    let request_header = supplied_request_id
        .unwrap_or_else(|| format!("guang-video-{}", chrono::Utc::now().timestamp_millis()));
    let result = async {
        let response = http_client(60)?
            .post(submit_endpoint(&request.endpoint)?)
            .bearer_auth(request.api_key.trim())
            .header("x-jdcloud-request-id", request_header)
            .json(&json!({ "apiId": request.api_id, "params": request.params }))
            .send()
            .await
            .map_err(|error| format!("提交视频任务失败：{error}"))?;
        let status = response.status();
        let raw: Value = response
            .json()
            .await
            .map_err(|error| format!("视频接口响应无法解析：{error}"))?;
        if !status.is_success() || raw.get("error").is_some_and(|error| !error.is_null()) {
            return Err(format!("视频接口返回 HTTP {}：{}", status.as_u16(), raw));
        }
        let task_id =
            task_id_from_value(&raw).ok_or_else(|| format!("视频接口未返回任务 ID：{raw}"))?;
        Ok(VideoGenerationSubmitResponse { task_id, raw })
    }
    .await;

    if let Some(key) = cache_key {
        let mut cache = video_submit_cache().lock().await;
        match &result {
            Ok(response) => {
                cache.insert(key, CachedVideoSubmit::Complete(response.clone()));
            }
            Err(_) => {
                cache.remove(&key);
            }
        }
    }
    result
}

pub async fn query_video_generation(request: VideoGenerationQueryRequest) -> Result<Value, String> {
    if request.api_key.trim().is_empty() {
        return Err("视频 API Key 未设置".to_string());
    }
    let response = http_client(45)?
        .post(query_endpoint(&request.endpoint)?)
        .bearer_auth(request.api_key.trim())
        .header(
            "x-jdcloud-request-id",
            format!(
                "guang-video-query-{}",
                chrono::Utc::now().timestamp_millis()
            ),
        )
        .json(&json!({ "genTaskId": request.task_id }))
        .send()
        .await
        .map_err(|error| format!("查询视频任务失败：{error}"))?;
    let status = response.status();
    let raw: Value = response
        .json()
        .await
        .map_err(|error| format!("视频查询响应无法解析：{error}"))?;
    if !status.is_success() {
        return Err(format!("视频查询返回 HTTP {}：{}", status.as_u16(), raw));
    }
    Ok(raw)
}

fn safe_video_task_id(task_id: &str) -> String {
    let normalized: String = task_id
        .trim()
        .chars()
        .filter(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_'))
        .take(48)
        .collect();
    if normalized.is_empty() {
        "task".to_string()
    } else {
        normalized
    }
}

fn video_extension(url: &reqwest::Url) -> &'static str {
    let extension = Path::new(url.path())
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    if extension.eq_ignore_ascii_case("webm") {
        "webm"
    } else if extension.eq_ignore_ascii_case("mov") {
        "mov"
    } else if extension.eq_ignore_ascii_case("m4v") {
        "m4v"
    } else if extension.eq_ignore_ascii_case("mkv") {
        "mkv"
    } else {
        "mp4"
    }
}

async fn available_video_path(
    output_dir: &Path,
    base_name: &str,
    extension: &str,
) -> Result<PathBuf, String> {
    for suffix in 0..10_000_u32 {
        let file_name = if suffix == 0 {
            format!("{base_name}.{extension}")
        } else {
            format!("{base_name}-{suffix}.{extension}")
        };
        let candidate = output_dir.join(file_name);
        match tokio::fs::metadata(&candidate).await {
            Ok(_) => continue,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(candidate),
            Err(error) => return Err(format!("检查视频保存路径失败：{error}")),
        }
    }
    Err("保存目录中存在过多同名视频，请更换保存目录后重试".to_string())
}

pub async fn download_generated_video(
    request: VideoResultDownloadRequest,
) -> Result<VideoResultDownloadResponse, String> {
    let output_dir_text = request.output_dir.trim();
    if output_dir_text.is_empty() {
        return Err("视频保存路径不能为空".to_string());
    }

    let video_url = reqwest::Url::parse(request.video_url.trim())
        .map_err(|_| "生成结果不是有效的视频地址".to_string())?;
    if video_url.scheme() != "https" {
        return Err("仅允许保存 HTTPS 视频结果".to_string());
    }

    let output_dir = PathBuf::from(output_dir_text);
    tokio::fs::create_dir_all(&output_dir)
        .await
        .map_err(|error| format!("创建视频保存目录失败：{error}"))?;
    let metadata = tokio::fs::metadata(&output_dir)
        .await
        .map_err(|error| format!("读取视频保存目录失败：{error}"))?;
    if !metadata.is_dir() {
        return Err("视频保存路径不是文件夹".to_string());
    }

    let extension = video_extension(&video_url);
    let file_prefix = request
        .file_prefix
        .as_deref()
        .map(str::trim)
        .filter(|value| {
            !value.is_empty()
                && value.len() <= 32
                && value
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
        })
        .unwrap_or("happyhorse");
    let base_name = format!(
        "{}-{}-{}",
        file_prefix,
        chrono::Utc::now().format("%Y%m%d-%H%M%S"),
        safe_video_task_id(&request.task_id)
    );
    let final_path = available_video_path(&output_dir, &base_name, extension).await?;
    let final_file_name = final_path
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| "无法生成有效的视频文件名".to_string())?
        .to_string();
    let partial_path = output_dir.join(format!(".{final_file_name}.part"));

    let result = async {
        let response = http_client(1_800)?
            .get(video_url)
            .send()
            .await
            .map_err(|error| format!("下载生成视频失败：{}", error.without_url()))?;
        let status = response.status();
        if !status.is_success() {
            return Err(format!("下载生成视频返回 HTTP {}", status.as_u16()));
        }
        if response
            .content_length()
            .is_some_and(|length| length > MAX_VIDEO_DOWNLOAD_BYTES)
        {
            return Err("生成视频超过 2GB 保存上限".to_string());
        }

        let mut file = tokio::fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&partial_path)
            .await
            .map_err(|error| format!("创建视频临时文件失败：{error}"))?;
        let mut bytes_written = 0_u64;
        let mut stream = response.bytes_stream();
        while let Some(chunk) = stream.next().await {
            let chunk =
                chunk.map_err(|error| format!("接收生成视频数据失败：{}", error.without_url()))?;
            bytes_written = bytes_written
                .checked_add(chunk.len() as u64)
                .ok_or_else(|| "生成视频大小计算溢出".to_string())?;
            if bytes_written > MAX_VIDEO_DOWNLOAD_BYTES {
                return Err("生成视频超过 2GB 保存上限".to_string());
            }
            file.write_all(&chunk)
                .await
                .map_err(|error| format!("写入生成视频失败：{error}"))?;
        }
        file.flush()
            .await
            .map_err(|error| format!("刷新生成视频文件失败：{error}"))?;
        drop(file);
        tokio::fs::rename(&partial_path, &final_path)
            .await
            .map_err(|error| format!("完成生成视频保存失败：{error}"))?;
        Ok(bytes_written)
    }
    .await;

    match result {
        Ok(bytes_written) => Ok(VideoResultDownloadResponse {
            file_path: final_path.to_string_lossy().to_string(),
            file_name: final_file_name,
            bytes_written,
        }),
        Err(error) => {
            let _ = tokio::fs::remove_file(&partial_path).await;
            Err(error)
        }
    }
}

pub async fn get_seedance_asset_detail(
    request: SeedanceAssetDetailRequest,
) -> Result<SeedanceAssetDetail, String> {
    if request.local_asset_id == 0 {
        return Err("素材本地 ID 必须是正整数".to_string());
    }
    if request.api_key.trim().is_empty() {
        return Err("视频 API Key 未设置".to_string());
    }
    let endpoint = format!(
        "{}/v1/asset/detail/{}",
        seedance_open_api_base(&request.endpoint)?,
        request.local_asset_id
    );
    let response = http_client(30)?
        .post(endpoint)
        .bearer_auth(request.api_key.trim())
        .send()
        .await
        .map_err(|error| format!("查询 Seedance 云端素材失败：{error}"))?;
    let status_code = response.status();
    let raw: Value = response
        .json()
        .await
        .map_err(|error| format!("云端素材响应无法解析：{error}"))?;
    if !status_code.is_success() || raw.get("error").is_some_and(|error| !error.is_null()) {
        return Err(format!(
            "云端素材接口返回 HTTP {}：{}",
            status_code.as_u16(),
            raw
        ));
    }
    let asset = raw
        .pointer("/result/asset")
        .ok_or_else(|| format!("云端素材接口没有返回 asset：{raw}"))?;
    let asset_id = asset
        .get("assetId")
        .and_then(Value::as_str)
        .filter(|value| value.starts_with("asset-"))
        .ok_or_else(|| "云端素材没有有效 assetId".to_string())?
        .to_string();
    let status = asset.get("status").and_then(Value::as_i64).unwrap_or(-1);
    let vendor_status = asset
        .get("vendorStatus")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    if status != 1 || vendor_status != "Active" {
        return Err(format!(
            "素材尚不可用于生成：status={status}, vendorStatus={vendor_status}"
        ));
    }
    Ok(SeedanceAssetDetail {
        local_asset_id: request.local_asset_id,
        asset_id,
        asset_name: asset
            .get("assetName")
            .and_then(Value::as_str)
            .unwrap_or("未命名素材")
            .to_string(),
        asset_type: asset
            .get("assetType")
            .and_then(Value::as_str)
            .unwrap_or("Image")
            .to_string(),
        group_name: asset
            .get("groupName")
            .and_then(Value::as_str)
            .unwrap_or("未分组")
            .to_string(),
        vendor_url: asset
            .get("vendorUrl")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
        status,
        vendor_status,
    })
}

pub async fn get_seedance_cloud_group(
    request: SeedanceCloudGroupRequest,
) -> Result<SeedanceCloudGroup, String> {
    if request.group_id.trim().is_empty() {
        return Err("素材组合 ID 不能为空".to_string());
    }
    if request.api_key.trim().is_empty() {
        return Err("视频 API Key 未设置".to_string());
    }
    let response = http_client(30)?
        .post(seedance_v3_action_endpoint(
            &request.endpoint,
            "GetAssetGroup",
        )?)
        .bearer_auth(request.api_key.trim())
        .json(&json!({
            "Id": request.group_id.trim(),
            "ProjectName": request.project_name.as_deref().unwrap_or("default"),
        }))
        .send()
        .await
        .map_err(|error| format!("读取 Seedance 素材分类失败：{error}"))?;
    let status = response.status();
    let raw: Value = response
        .json()
        .await
        .map_err(|error| format!("素材分类响应无法解析：{error}"))?;
    if !status.is_success() || cloud_api_error(&raw).is_some() {
        return Err(format!(
            "素材分类接口返回 HTTP {}：{}",
            status.as_u16(),
            cloud_api_error(&raw).unwrap_or_else(|| raw.to_string())
        ));
    }
    let result = raw
        .get("Result")
        .or_else(|| raw.get("result"))
        .ok_or_else(|| format!("素材分类接口没有返回 Result：{raw}"))?;
    Ok(SeedanceCloudGroup {
        id: result
            .get("Id")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
        name: result
            .get("Name")
            .and_then(Value::as_str)
            .unwrap_or("未命名分类")
            .to_string(),
        description: result
            .get("Description")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
        group_type: result
            .get("GroupType")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
        project_name: result
            .get("ProjectName")
            .and_then(Value::as_str)
            .unwrap_or("default")
            .to_string(),
    })
}

pub async fn list_seedance_cloud_assets(
    request: SeedanceCloudAssetListRequest,
) -> Result<SeedanceCloudAssetList, String> {
    if request.group_id.trim().is_empty() {
        return Err("素材组合 ID 不能为空".to_string());
    }
    if request.api_key.trim().is_empty() {
        return Err("视频 API Key 未设置".to_string());
    }
    let page_size = request.page_size.unwrap_or(100).clamp(1, 100);
    let mut body = json!({
        "GroupId": request.group_id.trim(),
        "PageSize": page_size,
        "ProjectName": request.project_name.as_deref().unwrap_or("default"),
    });
    if let Some(token) = request
        .page_token
        .as_deref()
        .filter(|value| !value.trim().is_empty())
    {
        body["PageToken"] = json!(token.trim());
    }
    if let Some(name) = request
        .name
        .as_deref()
        .filter(|value| !value.trim().is_empty())
    {
        body["Name"] = json!(name.trim());
    }
    let response = http_client(30)?
        .post(seedance_v3_action_endpoint(
            &request.endpoint,
            "ListAssets",
        )?)
        .bearer_auth(request.api_key.trim())
        .json(&body)
        .send()
        .await
        .map_err(|error| format!("读取 Seedance 素材列表失败：{error}"))?;
    let status = response.status();
    let raw: Value = response
        .json()
        .await
        .map_err(|error| format!("素材列表响应无法解析：{error}"))?;
    if !status.is_success() || cloud_api_error(&raw).is_some() {
        return Err(format!(
            "素材列表接口返回 HTTP {}：{}",
            status.as_u16(),
            cloud_api_error(&raw).unwrap_or_else(|| raw.to_string())
        ));
    }
    let result = raw
        .get("Result")
        .or_else(|| raw.get("result"))
        .ok_or_else(|| format!("素材列表接口没有返回 Result：{raw}"))?;
    let items = result
        .get("Items")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .map(|item| SeedanceCloudAsset {
                    id: item
                        .get("Id")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                    name: item
                        .get("Name")
                        .and_then(Value::as_str)
                        .unwrap_or("未命名素材")
                        .to_string(),
                    asset_type: item
                        .get("AssetType")
                        .and_then(Value::as_str)
                        .unwrap_or("Image")
                        .to_string(),
                    status: item
                        .get("Status")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                    url: item
                        .get("URL")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                    created_time: item
                        .get("CreatedTime")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(SeedanceCloudAssetList {
        items,
        total_count: result
            .get("TotalCount")
            .and_then(Value::as_u64)
            .unwrap_or(0),
        next_page_token: result
            .get("NextPageToken")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::{
        query_endpoint, safe_video_task_id, seedance_v3_action_endpoint, submit_endpoint,
        task_id_from_value, video_extension,
    };
    use serde_json::json;

    #[test]
    fn seedance_endpoints_accept_base_or_submit_url() {
        assert_eq!(
            submit_endpoint("https://model.jdcloud.com/joycreator/openApi").unwrap(),
            "https://model.jdcloud.com/joycreator/openApi/submitTask"
        );
        assert_eq!(
            query_endpoint("https://model.jdcloud.com/joycreator/openApi/submitTask").unwrap(),
            "https://model.jdcloud.com/joycreator/openApi/queryTasKResult"
        );
    }

    #[test]
    fn task_id_supports_documented_seedance_shape() {
        assert_eq!(
            task_id_from_value(&json!({ "success": true, "genTaskId": "task-123" })),
            Some("task-123".to_string())
        );
        assert_eq!(
            task_id_from_value(&json!({
                "error": null,
                "result": {
                    "result": {
                        "success": true,
                        "genTaskId": "task-nested-456"
                    }
                }
            })),
            Some("task-nested-456".to_string())
        );
    }

    #[test]
    fn cloud_asset_base_is_derived_from_submit_endpoint() {
        assert_eq!(
            super::seedance_open_api_base(
                "https://model.jdcloud.com/joycreator/openApi/submitTask"
            )
            .unwrap(),
            "https://model.jdcloud.com/joycreator/openApi"
        );
    }

    #[test]
    fn cloud_asset_actions_use_documented_v3_route() {
        assert_eq!(
            seedance_v3_action_endpoint(
                "https://seedance.example.com/api/v3/contents/generations/tasks",
                "ListAssets"
            )
            .unwrap()
            .as_str(),
            "https://seedance.example.com/api/v3/?Action=ListAssets&Version=2024-01-01"
        );
        assert!(seedance_v3_action_endpoint(
            "https://model.jdcloud.com/joycreator/openApi/submitTask",
            "ListAssets"
        )
        .is_err());
    }

    #[test]
    fn video_download_file_parts_are_sanitized() {
        assert_eq!(safe_video_task_id(" task:/\\*123 "), "task123");
        assert_eq!(safe_video_task_id("***"), "task");
        assert_eq!(safe_video_task_id(&"a".repeat(60)).len(), 48);
        assert_eq!(
            video_extension(
                &reqwest::Url::parse("https://example.com/result.webm?token=1").unwrap()
            ),
            "webm"
        );
        assert_eq!(
            video_extension(&reqwest::Url::parse("https://example.com/result.exe").unwrap()),
            "mp4"
        );
    }
}

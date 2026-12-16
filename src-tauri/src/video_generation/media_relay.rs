use super::{
    http_client, VideoRelayHealth, VideoRelayPathUploadRequest, VideoRelayUploadRequest,
    VideoRelayUploadResponse,
};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use reqwest::{multipart, Client, StatusCode, Url};
use serde_json::Value;
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tokio_util::io::ReaderStream;

const MAX_RELAY_BYTES: usize = 50 * 1024 * 1024;
const MAX_RELAY_BASE64_CHARS: usize = MAX_RELAY_BYTES.div_ceil(3) * 4;

fn relay_upload_url() -> Result<Url, String> {
    let value = std::env::var("GUANG_MEDIA_RELAY_URL").unwrap_or_default();
    let url = Url::parse(value.trim())
        .map_err(|_| "请设置 GUANG_MEDIA_RELAY_URL 为自己的素材上传端点。".to_string())?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("素材上传端点必须是 HTTPS URL，且不能包含用户名或密码。".into());
    }
    Ok(url)
}

pub async fn check_video_relay() -> Result<VideoRelayHealth, String> {
    let response = http_client(15)?
        .get(
            relay_upload_url()?
                .join("/")
                .map_err(|error| error.to_string())?,
        )
        .send()
        .await
        .map_err(|error| format!("图片中转不可达：{error}"))?;
    let status = response.status().as_u16();
    Ok(VideoRelayHealth {
        available: response.status().is_success(),
        status,
        message: if response.status().is_success() {
            "图片中转连接正常；实际素材上传后还会进行公网回读验证。".to_string()
        } else {
            format!("图片中转返回 HTTP {status}")
        },
    })
}

async fn verify_public_url(client: &Client, url: &str) -> Result<(), String> {
    let response = client
        .get(url)
        .header(reqwest::header::RANGE, "bytes=0-0")
        .send()
        .await
        .map_err(|error| format!("上传已返回链接，但公网回读失败：{error}"))?;
    if response.status().is_success() || response.status() == StatusCode::PARTIAL_CONTENT {
        Ok(())
    } else {
        Err(format!(
            "上传已返回链接，但公网回读返回 HTTP {}",
            response.status().as_u16()
        ))
    }
}

pub async fn upload_video_relay(
    request: VideoRelayUploadRequest,
) -> Result<VideoRelayUploadResponse, String> {
    let encoded = request.data_base64.trim();
    if encoded.is_empty() {
        return Err("不能上传空文件".to_string());
    }
    if encoded.len() > MAX_RELAY_BASE64_CHARS {
        return Err("文件超过图片中转 50MB 上限".to_string());
    }
    let bytes = BASE64
        .decode(encoded)
        .map_err(|error| format!("上传文件 Base64 数据无效：{error}"))?;
    if bytes.is_empty() {
        return Err("不能上传空文件".to_string());
    }
    if bytes.len() > MAX_RELAY_BYTES {
        return Err("文件超过图片中转 50MB 上限".to_string());
    }
    let file_name = request.file_name.trim();
    if file_name.is_empty() || file_name.contains(['/', '\\']) {
        return Err("文件名无效".to_string());
    }

    upload_relay_bytes(bytes, file_name, request.mime_type.trim()).await
}

pub async fn upload_video_relay_path(
    request: VideoRelayPathUploadRequest,
) -> Result<VideoRelayUploadResponse, String> {
    let path = PathBuf::from(request.file_path.trim());
    if !path.is_absolute() || !path.is_file() {
        return Err("中转上传文件不存在或不是绝对路径".to_string());
    }
    let metadata = tokio::fs::metadata(&path)
        .await
        .map_err(|error| format!("读取中转文件信息失败：{error}"))?;
    if metadata.len() == 0 {
        return Err("不能上传空文件".to_string());
    }
    if metadata.len() > MAX_RELAY_BYTES as u64 {
        return Err("文件超过图片中转 50MB 上限".to_string());
    }
    let file_name = path
        .file_name()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "文件名无效".to_string())?;
    let mime_type = request
        .mime_type
        .unwrap_or_else(|| guess_media_mime(&path).to_string());
    upload_relay_path_stream(&path, file_name, mime_type.trim(), metadata.len()).await
}

async fn upload_relay_path_stream(
    path: &Path,
    file_name: &str,
    mime_type: &str,
    file_size: u64,
) -> Result<VideoRelayUploadResponse, String> {
    let client = http_client(180)?;
    let mut last_error = String::new();
    for attempt in 0..3 {
        let file = tokio::fs::File::open(path)
            .await
            .map_err(|error| format!("读取中转文件失败：{error}"))?;
        let body = reqwest::Body::wrap_stream(ReaderStream::new(file));
        let mut part =
            multipart::Part::stream_with_length(body, file_size).file_name(file_name.to_string());
        if !mime_type.is_empty() {
            part = part
                .mime_str(mime_type)
                .map_err(|error| format!("文件类型无效：{error}"))?;
        }
        match client
            .post(relay_upload_url()?)
            .multipart(multipart::Form::new().part("file", part))
            .send()
            .await
        {
            Ok(response) => match parse_relay_response(&client, response, mime_type).await {
                Ok(result) => return Ok(result),
                Err(error) => last_error = error,
            },
            Err(error) => last_error = error.to_string(),
        }
        if attempt < 2 {
            tokio::time::sleep(Duration::from_millis(700 * (attempt + 1) as u64)).await;
        }
    }
    Err(format!("图片中转上传重试 3 次仍失败：{last_error}"))
}

fn guess_media_mime(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "m4a" => "audio/mp4",
        _ => "application/octet-stream",
    }
}

async fn upload_relay_bytes(
    bytes: Vec<u8>,
    file_name: &str,
    mime_type: &str,
) -> Result<VideoRelayUploadResponse, String> {
    let client = http_client(180)?;
    let mut last_error = String::new();
    for attempt in 0..3 {
        let mut part = multipart::Part::bytes(bytes.clone()).file_name(file_name.to_string());
        if !mime_type.is_empty() {
            part = part
                .mime_str(mime_type)
                .map_err(|error| format!("文件类型无效：{error}"))?;
        }
        let response = client
            .post(relay_upload_url()?)
            .multipart(multipart::Form::new().part("file", part))
            .send()
            .await;

        match response {
            Ok(response) => {
                let status = response.status();
                let body: Value = response
                    .json()
                    .await
                    .map_err(|error| format!("图片中转返回了无法解析的数据：{error}"))?;
                if !status.is_success() || body.get("status").and_then(Value::as_str) != Some("ok")
                {
                    let reason = body
                        .get("reason")
                        .and_then(Value::as_str)
                        .unwrap_or("未知上传错误");
                    if status.is_server_error() && attempt < 2 {
                        last_error = format!("HTTP {}：{reason}", status.as_u16());
                    } else {
                        return Err(format!("图片中转上传失败：{reason}"));
                    }
                } else {
                    let url = body
                        .get("url")
                        .and_then(Value::as_str)
                        .filter(|value| value.starts_with("https://"))
                        .ok_or_else(|| "图片中转未返回有效 HTTPS URL".to_string())?
                        .to_string();
                    verify_public_url(&client, &url).await?;
                    return Ok(VideoRelayUploadResponse {
                        hash: body
                            .get("hash")
                            .and_then(Value::as_str)
                            .unwrap_or_default()
                            .to_string(),
                        url,
                        file_type: body
                            .get("filetype")
                            .and_then(Value::as_str)
                            .unwrap_or(mime_type)
                            .to_string(),
                        duplicate: body
                            .get("duplicate")
                            .and_then(Value::as_bool)
                            .unwrap_or(false),
                        delete_url: body
                            .get("delete_url")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                        verified: true,
                    });
                }
            }
            Err(error) => {
                last_error = error.to_string();
                if attempt == 2 {
                    break;
                }
            }
        }
        tokio::time::sleep(Duration::from_millis(700 * (attempt + 1) as u64)).await;
    }
    Err(format!("图片中转上传重试 3 次仍失败：{last_error}"))
}

async fn parse_relay_response(
    client: &Client,
    response: reqwest::Response,
    fallback_mime: &str,
) -> Result<VideoRelayUploadResponse, String> {
    let status = response.status();
    let body: Value = response
        .json()
        .await
        .map_err(|error| format!("图片中转返回了无法解析的数据：{error}"))?;
    if !status.is_success() || body.get("status").and_then(Value::as_str) != Some("ok") {
        let reason = body
            .get("reason")
            .and_then(Value::as_str)
            .unwrap_or("未知上传错误");
        return Err(format!("HTTP {}：{reason}", status.as_u16()));
    }
    let url = body
        .get("url")
        .and_then(Value::as_str)
        .filter(|value| value.starts_with("https://"))
        .ok_or_else(|| "图片中转未返回有效 HTTPS URL".to_string())?
        .to_string();
    verify_public_url(client, &url).await?;
    Ok(VideoRelayUploadResponse {
        hash: body
            .get("hash")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
        url,
        file_type: body
            .get("filetype")
            .and_then(Value::as_str)
            .unwrap_or(fallback_mime)
            .to_string(),
        duplicate: body
            .get("duplicate")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        delete_url: body
            .get("delete_url")
            .and_then(Value::as_str)
            .map(str::to_string),
        verified: true,
    })
}

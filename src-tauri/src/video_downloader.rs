use anyhow::{anyhow, Context, Result};
use chrono::Local;
use regex::Regex;
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, REFERER, USER_AGENT};
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;

const INLINE_SAFE_VIDEO_BYTES: u64 = 15 * 1024 * 1024;

struct ResolvedPage {
    url: String,
    text: String,
    cookie_header: String,
}

#[derive(Debug, Clone)]
struct VideoCandidate {
    url: String,
    data_size: Option<u64>,
    bit_rate: Option<u64>,
    width: Option<u64>,
    height: Option<u64>,
}

#[derive(Debug, Clone, Copy, Default)]
struct CandidateMeta {
    data_size: Option<u64>,
    bit_rate: Option<u64>,
    width: Option<u64>,
    height: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadVideoResponse {
    pub file_path: String,
    pub file_name: String,
    pub mime_type: String,
    pub size: u64,
}

pub async fn download_douyin_video(url: String) -> Result<DownloadVideoResponse, String> {
    download_douyin_video_inner(&url)
        .await
        .map_err(|error| error.to_string())
}

async fn download_douyin_video_inner(input: &str) -> Result<DownloadVideoResponse> {
    let mut debug_lines = Vec::new();
    let source_url = extract_first_url(input).ok_or_else(|| anyhow!("未识别到有效视频链接"))?;
    debug_lines.push(format!("source_url={}", source_url));
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::limited(10))
        .timeout(std::time::Duration::from_secs(90))
        .build()
        .context("初始化下载客户端失败")?;

    let resolved_page = resolve_page(&client, &source_url).await?;
    debug_lines.push(format!("resolved_url={}", resolved_page.url));
    debug_lines.push(format!("page_chars={}", resolved_page.text.chars().count()));
    debug_lines.push(format!(
        "cookie_present={}",
        !resolved_page.cookie_header.is_empty()
    ));
    let aweme_id = extract_aweme_id(&resolved_page.url)
        .or_else(|| extract_aweme_id(&resolved_page.text))
        .ok_or_else(|| with_debug("无法从链接提取抖音视频 ID", &debug_lines))?;
    debug_lines.push(format!("aweme_id={}", aweme_id));

    let mut detail_with_source =
        fetch_aweme_detail(&client, &aweme_id, &resolved_page.cookie_header)
            .await
            .map(|detail| (detail, "api".to_string()))
            .or_else(|| {
                extract_aweme_detail_from_ssr(&resolved_page.text, &aweme_id)
                    .map(|detail| (detail, "ssr".to_string()))
            });

    if detail_with_source.is_none() {
        detail_with_source = fetch_jingxuan_ssr_detail(&client, &aweme_id)
            .await
            .map(|detail| (detail, "jingxuan_ssr".to_string()));
    }

    let (detail, detail_source) = detail_with_source.ok_or_else(|| {
        with_debug(
            "无法获取抖音视频详情，请确认链接有效或内容公开",
            &debug_lines,
        )
    })?;
    debug_lines.push(format!("detail_source={}", detail_source));
    debug_lines.extend(describe_aweme_detail(&detail));
    let candidates = get_auto_video_candidates(&detail);
    debug_lines.push(format!("candidate_count={}", candidates.len()));
    if candidates.is_empty() {
        return Err(with_debug(
            "已获取视频详情，但未找到可下载的视频地址",
            &debug_lines,
        ));
    }

    for (index, candidate) in candidates.iter().enumerate() {
        debug_lines.push(format!(
            "try_candidate_{} size={} bitRate={} resolution={}x{} url={}",
            index + 1,
            candidate.data_size.unwrap_or(0),
            candidate.bit_rate.unwrap_or(0),
            candidate.width.unwrap_or(0),
            candidate.height.unwrap_or(0),
            mask_url(&candidate.url)
        ));
        if let Ok(response) = try_download_candidate(&client, &candidate.url).await {
            return Ok(response);
        }
    }

    Err(with_debug(
        "未能从链接中解析到可下载视频，可能需要平台登录态或链接已失效",
        &debug_lines,
    ))
}

fn with_debug(message: &str, debug_lines: &[String]) -> anyhow::Error {
    anyhow!(
        "{}\n[DouyinDownloadDebug]\n{}",
        message,
        debug_lines.join("\n")
    )
}

async fn resolve_page(client: &reqwest::Client, url: &str) -> Result<ResolvedPage> {
    let response = client
        .get(url)
        .headers(default_headers())
        .send()
        .await
        .with_context(|| format!("无法访问视频链接: {}", url))?;
    let resolved = response.url().to_string();
    let cookie_header = collect_set_cookie(response.headers());
    let page = response.text().await.unwrap_or_default();
    Ok(ResolvedPage {
        url: resolved,
        text: page,
        cookie_header,
    })
}

fn collect_set_cookie(headers: &HeaderMap) -> String {
    headers
        .get_all("set-cookie")
        .iter()
        .filter_map(|value| value.to_str().ok())
        .filter_map(|value| value.split(';').next())
        .filter(|value| !value.trim().is_empty())
        .map(|value| value.trim().to_string())
        .collect::<Vec<_>>()
        .join("; ")
}

async fn fetch_jingxuan_ssr_detail(client: &reqwest::Client, aweme_id: &str) -> Option<Value> {
    let url = format!("https://www.douyin.com/jingxuan?modal_id={}", aweme_id);
    let response = client
        .get(url)
        .headers(default_headers())
        .send()
        .await
        .ok()?;
    let text = response.text().await.ok()?;
    extract_aweme_detail_from_ssr(&text, aweme_id)
}

fn default_headers() -> HeaderMap {
    let mut headers = HeaderMap::new();
    headers.insert(
    USER_AGENT,
    HeaderValue::from_static(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    ),
  );
    headers.insert(ACCEPT, HeaderValue::from_static("*/*"));
    headers.insert(REFERER, HeaderValue::from_static("https://www.douyin.com/"));
    headers
}

fn extract_first_url(input: &str) -> Option<String> {
    let re = Regex::new(r#"https?://[^\s"'<>，。；；、]+"#).ok()?;
    re.find(input).map(|item| {
        item.as_str()
            .trim_end_matches(|ch: char| matches!(ch, ')' | ']' | '}' | ',' | '.' | ';'))
            .to_string()
    })
}

fn extract_aweme_id(text: &str) -> Option<String> {
    let patterns = [
        r#"/video/(\d+)"#,
        r#"aweme_id=(\d+)"#,
        r#""aweme_id"\s*:\s*"?(\d+)"?"#,
        r#""awemeId"\s*:\s*"?(\d+)"?"#,
        r#""itemId"\s*:\s*"?(\d+)"?"#,
    ];

    for pattern in patterns {
        if let Ok(re) = Regex::new(pattern) {
            if let Some(caps) = re.captures(text) {
                if let Some(id) = caps.get(1) {
                    return Some(id.as_str().to_string());
                }
            }
        }
    }
    None
}

async fn fetch_aweme_detail(
    client: &reqwest::Client,
    aweme_id: &str,
    cookie_header: &str,
) -> Option<Value> {
    let endpoints = [
    format!(
      "https://www.douyin.com/aweme/v1/web/aweme/detail/?aweme_id={}&aid=1128&device_platform=webapp",
      aweme_id
    ),
    format!(
      "https://www.iesdouyin.com/web/api/v2/aweme/iteminfo/?item_ids={}",
      aweme_id
    ),
  ];

    for endpoint in endpoints {
        let mut headers = default_headers();
        if !cookie_header.is_empty() {
            if let Ok(value) = HeaderValue::from_str(cookie_header) {
                headers.insert("cookie", value);
            }
        }
        let Ok(response) = client.get(endpoint).headers(headers).send().await else {
            continue;
        };
        if !response.status().is_success() {
            continue;
        }
        let Ok(json) = response.json::<Value>().await else {
            continue;
        };
        if let Some(detail) = find_aweme_detail(&json, aweme_id) {
            return Some(detail);
        }
    }

    None
}

fn extract_aweme_detail_from_ssr(page_text: &str, aweme_id: &str) -> Option<Value> {
    let render_re =
        Regex::new(r#"<script[^>]+id=["']RENDER_DATA["'][^>]*>(?P<data>.*?)</script>"#).ok()?;
    if let Some(caps) = render_re.captures(page_text) {
        let raw = caps.name("data")?.as_str();
        let decoded = urlencoding::decode(raw).ok()?.to_string();
        if let Ok(json) = serde_json::from_str::<Value>(&decoded) {
            if let Some(detail) = find_aweme_detail(&json, aweme_id) {
                return Some(detail);
            }
        }
    }

    let router_re = Regex::new(r#"window\._ROUTER_DATA\s*=\s*(?P<data>\{.*?\})</script>"#).ok()?;
    if let Some(caps) = router_re.captures(page_text) {
        if let Ok(json) = serde_json::from_str::<Value>(caps.name("data")?.as_str()) {
            if let Some(detail) = find_aweme_detail(&json, aweme_id) {
                return Some(detail);
            }
        }
    }

    None
}

fn find_aweme_detail(value: &Value, aweme_id: &str) -> Option<Value> {
    match value {
        Value::Object(map) => {
            if map.get("video").is_some() && aweme_detail_matches(value, aweme_id) {
                return Some(value.clone());
            }
            for key in ["aweme_detail", "awemeDetail"] {
                if let Some(detail) = map.get(key) {
                    if aweme_detail_matches(detail, aweme_id) {
                        return Some(detail.clone());
                    }
                }
            }
            for item in map.values() {
                if let Some(detail) = find_aweme_detail(item, aweme_id) {
                    return Some(detail);
                }
            }
        }
        Value::Array(items) => {
            for item in items {
                if let Some(detail) = find_aweme_detail(item, aweme_id) {
                    return Some(detail);
                }
            }
        }
        _ => {}
    }
    None
}

fn aweme_detail_matches(detail: &Value, aweme_id: &str) -> bool {
    let Some(map) = detail.as_object() else {
        return false;
    };
    let id = map
        .get("aweme_id")
        .or_else(|| map.get("awemeId"))
        .or_else(|| map.get("id"))
        .and_then(|value| {
            value
                .as_str()
                .map(|text| text.to_string())
                .or_else(|| value.as_i64().map(|number| number.to_string()))
        });
    match id {
        Some(value) if !value.is_empty() => value == aweme_id,
        _ => false,
    }
}

fn get_auto_video_candidates(aweme: &Value) -> Vec<VideoCandidate> {
    let mut candidates = Vec::new();
    let video = aweme.get("video").unwrap_or(&Value::Null);

    if let Some(bit_rates) = video.get("bit_rate").and_then(|value| value.as_array()) {
        for rate in bit_rates {
            let meta = candidate_meta_from_rate(rate);
            push_url_list(rate.pointer("/play_addr/url_list"), meta, &mut candidates);
            push_url_list(
                rate.pointer("/play_addr_h264/url_list"),
                meta,
                &mut candidates,
            );
            push_url_list(
                rate.pointer("/play_addr_bytevc1/url_list"),
                meta,
                &mut candidates,
            );
        }
    }
    if let Some(bit_rates) = video.get("bitRateList").and_then(|value| value.as_array()) {
        for rate in bit_rates {
            let meta = candidate_meta_from_rate(rate);
            push_src_list(rate.get("playAddr"), meta, &mut candidates);
            push_src_list(rate.get("playAddrH265"), meta, &mut candidates);
            push_url_list(rate.pointer("/playAddr/urlList"), meta, &mut candidates);
            push_url_list(rate.pointer("/playAddr/url_list"), meta, &mut candidates);
        }
    }

    push_url_list(
        video.pointer("/play_addr/url_list"),
        video_level_meta(video, "playAddr"),
        &mut candidates,
    );
    push_url_list(
        video.pointer("/play_addr_h264/url_list"),
        video_level_meta(video, "playAddr"),
        &mut candidates,
    );
    push_url_list(
        video.pointer("/play_addr_bytevc1/url_list"),
        video_level_meta(video, "playAddr"),
        &mut candidates,
    );
    push_url_list(
        video.pointer("/download_addr/url_list"),
        video_level_meta(video, "downloadAddr"),
        &mut candidates,
    );
    push_url_list(
        video.pointer("/play_addr_265/url_list"),
        video_level_meta(video, "playAddrH265"),
        &mut candidates,
    );
    push_url_list(
        video.pointer("/playAddr/urlList"),
        video_level_meta(video, "playAddr"),
        &mut candidates,
    );
    push_url_list(
        video.pointer("/playAddrH265/urlList"),
        video_level_meta(video, "playAddrH265"),
        &mut candidates,
    );
    push_src_list(
        video.get("playAddr"),
        video_level_meta(video, "playAddr"),
        &mut candidates,
    );
    push_src_list(
        video.get("playAddrH265"),
        video_level_meta(video, "playAddrH265"),
        &mut candidates,
    );
    collect_video_urls_recursive(video, &mut candidates);

    let mut normalized = Vec::new();
    for candidate in candidates {
        let cleaned = clean_video_url(&candidate.url);
        if !cleaned.starts_with("http") {
            continue;
        }
        if !normalized
            .iter()
            .any(|item: &VideoCandidate| item.url == cleaned)
        {
            normalized.push(VideoCandidate {
                url: cleaned,
                ..candidate
            });
        }
    }
    normalized.sort_by(compare_video_candidates);
    normalized
}

fn compare_video_candidates(left: &VideoCandidate, right: &VideoCandidate) -> std::cmp::Ordering {
    use std::cmp::Ordering;

    let left_size = left.data_size;
    let right_size = right.data_size;
    let left_safe = left_size.is_some_and(|size| size <= INLINE_SAFE_VIDEO_BYTES);
    let right_safe = right_size.is_some_and(|size| size <= INLINE_SAFE_VIDEO_BYTES);

    match (left_safe, right_safe) {
        (true, false) => return Ordering::Less,
        (false, true) => return Ordering::Greater,
        (true, true) => {
            return right
                .bit_rate
                .unwrap_or(0)
                .cmp(&left.bit_rate.unwrap_or(0))
                .then_with(|| right_size.unwrap_or(0).cmp(&left_size.unwrap_or(0)));
        }
        (false, false) => {}
    }

    match (left_size, right_size) {
        (Some(left), Some(right)) => distance_to_inline_safe(left)
            .cmp(&distance_to_inline_safe(right))
            .then_with(|| right.cmp(&left)),
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        (None, None) => right.bit_rate.unwrap_or(0).cmp(&left.bit_rate.unwrap_or(0)),
    }
}

fn distance_to_inline_safe(size: u64) -> u64 {
    size.abs_diff(INLINE_SAFE_VIDEO_BYTES)
}

fn describe_aweme_detail(aweme: &Value) -> Vec<String> {
    let mut lines = Vec::new();
    let Some(video) = aweme.get("video") else {
        lines.push("video_present=false".to_string());
        return lines;
    };
    lines.push("video_present=true".to_string());
    if let Some(map) = video.as_object() {
        let keys = map.keys().cloned().collect::<Vec<_>>().join(",");
        lines.push(format!("video_keys={}", keys));
    }
    let bit_rate_count = video
        .get("bit_rate")
        .or_else(|| video.get("bitRateList"))
        .and_then(|value| value.as_array())
        .map(|items| items.len())
        .unwrap_or(0);
    lines.push(format!("bit_rate_count={}", bit_rate_count));
    for path in [
        "/play_addr/url_list",
        "/play_addr_h264/url_list",
        "/play_addr_bytevc1/url_list",
        "/download_addr/url_list",
        "/play_addr_265/url_list",
        "/playAddr",
        "/playAddrH265",
        "/bitRateList",
    ] {
        let count = if path.contains('/') {
            video
                .pointer(path)
                .and_then(|value| value.as_array())
                .map(|items| items.len())
                .unwrap_or(0)
        } else {
            video
                .get(path.trim_start_matches('/'))
                .and_then(|value| value.as_array())
                .map(|items| items.len())
                .unwrap_or(0)
        };
        lines.push(format!("path{}={}", path, count));
    }
    lines
}

fn candidate_meta_from_rate(rate: &Value) -> CandidateMeta {
    CandidateMeta {
        data_size: get_u64_field(rate, &["data_size", "dataSize", "size"]),
        bit_rate: get_u64_field(rate, &["bit_rate", "bitRate"]),
        width: get_u64_field(rate, &["width"]),
        height: get_u64_field(rate, &["height"]),
    }
}

fn video_level_meta(video: &Value, source: &str) -> CandidateMeta {
    let data_size = match source {
        "playAddrH265" => get_u64_field(
            video,
            &[
                "playAddrH265Size",
                "play_addr_h265_size",
                "dataSize",
                "data_size",
            ],
        ),
        "downloadAddr" => get_u64_field(
            video,
            &[
                "downloadAddrSize",
                "download_addr_size",
                "dataSize",
                "data_size",
            ],
        ),
        _ => get_u64_field(
            video,
            &["playAddrSize", "play_addr_size", "dataSize", "data_size"],
        ),
    };

    CandidateMeta {
        data_size,
        bit_rate: get_u64_field(video, &["bitRate", "bit_rate"]),
        width: get_u64_field(video, &["width"]),
        height: get_u64_field(video, &["height"]),
    }
}

fn get_u64_field(value: &Value, keys: &[&str]) -> Option<u64> {
    keys.iter().find_map(|key| {
        value.get(*key).and_then(|item| {
            item.as_u64()
                .or_else(|| item.as_i64().and_then(|number| u64::try_from(number).ok()))
                .or_else(|| item.as_str().and_then(|text| text.parse::<u64>().ok()))
        })
    })
}

fn build_candidate(url: &str, meta: CandidateMeta) -> VideoCandidate {
    VideoCandidate {
        url: url.to_string(),
        data_size: meta.data_size,
        bit_rate: meta.bit_rate,
        width: meta.width,
        height: meta.height,
    }
}

fn push_url_list(value: Option<&Value>, meta: CandidateMeta, output: &mut Vec<VideoCandidate>) {
    let Some(Value::Array(items)) = value else {
        return;
    };
    for item in items {
        if let Some(url) = item.as_str() {
            output.push(build_candidate(url, meta));
        }
    }
}

fn push_src_list(value: Option<&Value>, meta: CandidateMeta, output: &mut Vec<VideoCandidate>) {
    let Some(value) = value else {
        return;
    };
    match value {
        Value::Array(items) => {
            for item in items {
                if let Some(url) = item.as_str() {
                    output.push(build_candidate(url, meta));
                } else if let Some(url) = item.get("src").and_then(|value| value.as_str()) {
                    output.push(build_candidate(url, merge_meta(meta, item)));
                } else if let Some(url) = item.get("url").and_then(|value| value.as_str()) {
                    output.push(build_candidate(url, merge_meta(meta, item)));
                }
            }
        }
        Value::Object(map) => {
            if let Some(url) = map.get("src").and_then(|value| value.as_str()) {
                output.push(build_candidate(url, merge_meta(meta, value)));
            }
            let object_meta = merge_meta(meta, value);
            push_url_list(map.get("urlList"), object_meta, output);
            push_url_list(map.get("url_list"), object_meta, output);
        }
        Value::String(url) => output.push(build_candidate(url, meta)),
        _ => {}
    }
}

fn merge_meta(base: CandidateMeta, value: &Value) -> CandidateMeta {
    CandidateMeta {
        data_size: base
            .data_size
            .or_else(|| get_u64_field(value, &["data_size", "dataSize", "size"])),
        bit_rate: base
            .bit_rate
            .or_else(|| get_u64_field(value, &["bit_rate", "bitRate"])),
        width: base.width.or_else(|| get_u64_field(value, &["width"])),
        height: base.height.or_else(|| get_u64_field(value, &["height"])),
    }
}

fn collect_video_urls_recursive(value: &Value, output: &mut Vec<VideoCandidate>) {
    match value {
        Value::String(text) => {
            let cleaned = clean_video_url(text);
            let lower = cleaned.to_lowercase();
            if cleaned.starts_with("http")
                && (lower.contains("douyinvod")
                    || lower.contains(".mp4")
                    || lower.contains("/play/")
                    || lower.contains("video_id="))
            {
                output.push(build_candidate(&cleaned, CandidateMeta::default()));
            }
        }
        Value::Array(items) => {
            for item in items {
                collect_video_urls_recursive(item, output);
            }
        }
        Value::Object(map) => {
            for item in map.values() {
                collect_video_urls_recursive(item, output);
            }
        }
        _ => {}
    }
}

fn clean_video_url(raw: &str) -> String {
    let cleaned = raw
        .replace("\\/", "/")
        .replace("\\u0026", "&")
        .replace("&amp;", "&")
        .trim_matches('\\')
        .trim_matches('"')
        .trim_matches('\'')
        .to_string();
    if cleaned.starts_with("//") {
        format!("https:{}", cleaned)
    } else {
        cleaned
    }
}

fn mask_url(url: &str) -> String {
    let mut text = url.to_string();
    if text.len() > 180 {
        text.truncate(180);
        text.push_str("...");
    }
    text
}

async fn try_download_candidate(
    client: &reqwest::Client,
    candidate: &str,
) -> Result<DownloadVideoResponse> {
    let response = client
        .get(candidate)
        .headers(default_headers())
        .send()
        .await
        .with_context(|| format!("视频下载请求失败: {}", candidate))?;

    if !response.status().is_success() {
        return Err(anyhow!("视频下载失败: {}", response.status()));
    }

    let content_type = response
        .headers()
        .get("content-type")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("video/mp4")
        .to_string();
    let bytes = response.bytes().await.context("读取视频内容失败")?;
    if bytes.len() < 1024 {
        return Err(anyhow!("视频内容为空"));
    }
    if is_probably_html(&bytes) && !content_type.to_lowercase().contains("video") {
        return Err(anyhow!("候选地址返回 HTML"));
    }

    let file_name = format!("DY-{}.mp4", Local::now().format("%Y%m%d%H%M%S"));
    let output_dir = std::env::temp_dir().join("guanghe_video_downloads");
    tokio::fs::create_dir_all(&output_dir)
        .await
        .context("创建视频临时目录失败")?;
    let file_path = unique_file_path(output_dir, &file_name);
    tokio::fs::write(&file_path, &bytes)
        .await
        .context("保存下载视频失败")?;

    Ok(DownloadVideoResponse {
        file_name: file_path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or(&file_name)
            .to_string(),
        file_path: file_path.to_string_lossy().to_string(),
        mime_type: if content_type.to_lowercase().contains("video") {
            content_type
        } else {
            "video/mp4".to_string()
        },
        size: bytes.len() as u64,
    })
}

fn is_probably_html(bytes: &[u8]) -> bool {
    let take = bytes.iter().take(64).copied().collect::<Vec<_>>();
    let prefix = String::from_utf8_lossy(&take).to_lowercase();
    prefix.contains("<!doctype") || prefix.contains("<html")
}

fn unique_file_path(output_dir: PathBuf, file_name: &str) -> PathBuf {
    let stem = file_name.trim_end_matches(".mp4");
    let mut index = 0;
    loop {
        let name = if index == 0 {
            file_name.to_string()
        } else {
            format!("{}-{}.mp4", stem, index)
        };
        let path = output_dir.join(name);
        if !path.exists() {
            return path;
        }
        index += 1;
    }
}

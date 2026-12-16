use anyhow::{anyhow, Result};
use futures::{
    future::{select, Either},
    pin_mut, StreamExt,
};
use reqwest::{Client, Url};
use serde_json::{json, Map, Value};
use std::{
    error::Error as StdError,
    future::Future,
    time::{Duration, Instant},
};

use crate::engine::JobControl;
use crate::image_parser::{extract_remote_image_urls, summarize_image_response};

const RETRYABLE_STATUS_CODES: [u16; 10] = [408, 429, 500, 502, 503, 504, 520, 521, 522, 524];
pub const INNER_RETRY_ATTEMPTS: usize = 10;
pub const IMAGE_CREATE_RETRY_ATTEMPTS: usize = 3;
// OpenAI-compatible image endpoints may return the final image synchronously
// after a long render. Keep submit timeout long; waiting-area release starts
// only after a provider returns a polling task id.
pub const IMAGE_SUBMIT_REQUEST_TIMEOUT_SECS: u64 = 1800;
pub const IMAGE_POLL_REQUEST_TIMEOUT_SECS: u64 = 15;
const INNER_RETRY_DELAY_SECS: u64 = 2;

fn build_legacy_multipart_submit_client() -> Result<reqwest_legacy::Client> {
    // GPT Image edits are a long synchronous multipart request on some
    // gateways. The known-good reference app uses reqwest 0.11's default
    // transport here, so keep this path isolated instead of changing every
    // provider client in the app.
    reqwest_legacy::Client::builder()
        .timeout(Duration::from_secs(IMAGE_SUBMIT_REQUEST_TIMEOUT_SECS))
        .build()
        .map_err(|err| anyhow!("legacy multipart client build failed: {}", err))
}

pub fn compact_response_preview(text: &str, max_len: usize) -> String {
    let normalized = text.replace('\n', "\\n").replace('\r', "\\r");
    if normalized.chars().count() <= max_len {
        normalized
    } else {
        let preview: String = normalized.chars().take(max_len).collect();
        format!("{}... [truncated]", preview)
    }
}

pub(crate) fn redact_url(raw: &str) -> String {
    match Url::parse(raw) {
        Ok(mut parsed) => {
            if parsed
                .query_pairs()
                .any(|(key, _)| key.eq_ignore_ascii_case("key"))
            {
                let pairs = parsed
                    .query_pairs()
                    .map(|(key, value)| {
                        if key.eq_ignore_ascii_case("key") {
                            (key.to_string(), "***".to_string())
                        } else {
                            (key.to_string(), value.to_string())
                        }
                    })
                    .collect::<Vec<_>>();
                parsed.query_pairs_mut().clear().extend_pairs(pairs);
            }
            parsed.to_string()
        }
        Err(_) => raw.replace("key=", "key=***"),
    }
}

fn redact_json_value(value: &Value) -> Value {
    match value {
        Value::Object(map) => {
            let mut output = Map::new();
            for (key, item) in map {
                let lower = key.to_ascii_lowercase();
                let redacted = if matches!(
                    lower.as_str(),
                    "api_key"
                        | "apikey"
                        | "authorization"
                        | "access_token"
                        | "refresh_token"
                        | "signing_secret"
                ) {
                    Value::String("***".into())
                } else if matches!(lower.as_str(), "data" | "b64_json" | "image" | "url") {
                    match item {
                        Value::String(text) if text.len() > 180 => Value::String(format!(
                            "[redacted string chars={} prefix={}]",
                            text.chars().count(),
                            text.chars().take(32).collect::<String>()
                        )),
                        _ => redact_json_value(item),
                    }
                } else {
                    redact_json_value(item)
                };
                output.insert(key.clone(), redacted);
            }
            Value::Object(output)
        }
        Value::Array(items) => Value::Array(items.iter().map(redact_json_value).collect()),
        Value::String(text) if text.len() > 500 || text.starts_with("data:image/") => {
            Value::String(format!(
                "[redacted string chars={} prefix={}]",
                text.chars().count(),
                text.chars().take(32).collect::<String>()
            ))
        }
        _ => value.clone(),
    }
}

fn redact_body_preview(text: &str, max_len: usize) -> String {
    if let Ok(value) = serde_json::from_str::<Value>(text) {
        if let Some(summary) = image_response_debug_summary(&value) {
            return summary;
        }
        return compact_response_preview(&redact_json_value(&value).to_string(), max_len);
    }
    compact_response_preview(text, max_len)
}

fn json_body_preview(body: &Value) -> String {
    compact_response_preview(&redact_json_value(body).to_string(), 4000)
}

fn image_response_debug_summary(value: &Value) -> Option<String> {
    fn count_image_payloads(value: &Value, counts: &mut (usize, usize)) {
        match value {
            Value::Object(map) => {
                for (key, child) in map {
                    let lower = key.to_ascii_lowercase();
                    if matches!(
                        lower.as_str(),
                        "data" | "b64_json" | "base64" | "image_base64"
                    ) {
                        if let Some(text) = child.as_str() {
                            if text.len() > 512 {
                                counts.0 += 1;
                                counts.1 += text.chars().count();
                                continue;
                            }
                        }
                    }
                    count_image_payloads(child, counts);
                }
            }
            Value::Array(items) => {
                for item in items {
                    count_image_payloads(item, counts);
                }
            }
            Value::String(text) if text.starts_with("data:image/") && text.len() > 512 => {
                counts.0 += 1;
                counts.1 += text.chars().count();
            }
            _ => {}
        }
    }

    fn has_image_response_markers(value: &Value) -> bool {
        match value {
            Value::Object(map) => {
                for (key, child) in map {
                    let lower = key.to_ascii_lowercase();
                    if matches!(
                        lower.as_str(),
                        "b64_json"
                            | "inline_data"
                            | "inlinedata"
                            | "file_data"
                            | "filedata"
                            | "image_url"
                            | "imageurl"
                    ) {
                        return true;
                    }
                    if has_image_response_markers(child) {
                        return true;
                    }
                }
                false
            }
            Value::Array(items) => items.iter().any(has_image_response_markers),
            Value::String(text) => {
                text.starts_with("data:image/")
                    || text.contains("/generated/")
                    || text.contains(".png")
                    || text.contains(".jpg")
                    || text.contains(".jpeg")
                    || text.contains(".webp")
            }
            _ => false,
        }
    }

    let mut payload_counts = (0usize, 0usize);
    count_image_payloads(value, &mut payload_counts);
    let remote_url_count = extract_remote_image_urls(value).len();
    if payload_counts.0 == 0 && remote_url_count == 0 && !has_image_response_markers(value) {
        return None;
    }

    Some(format!(
        "{} imagePayloads={} imagePayloadChars={} remoteUrls={}",
        summarize_image_response(value),
        payload_counts.0,
        payload_counts.1,
        remote_url_count
    ))
}

fn response_task_id(value: &Value) -> Option<&str> {
    fn nested_string_field<'a>(value: &'a Value, path: &[&str]) -> Option<&'a str> {
        let mut cursor = value;
        for key in path {
            cursor = cursor.get(*key)?;
        }
        cursor.as_str()
    }

    [
        &["id"][..],
        &["task_id"][..],
        &["taskId"][..],
        &["generation_id"][..],
        &["generationId"][..],
        &["data", "id"][..],
        &["data", "task_id"][..],
        &["data", "taskId"][..],
        &["data", "generation_id"][..],
        &["data", "generationId"][..],
        &["result", "id"][..],
        &["result", "task_id"][..],
        &["result", "taskId"][..],
        &["result", "generation_id"][..],
        &["result", "generationId"][..],
        &["task", "id"][..],
        &["task", "task_id"][..],
        &["task", "taskId"][..],
    ]
    .iter()
    .find_map(|path| nested_string_field(value, path))
    .map(str::trim)
    .filter(|value| !value.is_empty())
}

fn json_string_field_from_text(text: &str, key: &str) -> Option<String> {
    let needle = format!("\"{}\"", key);
    let start = text.find(&needle)?;
    let rest = &text[start + needle.len()..];
    let colon = rest.find(':')?;
    let after_colon = rest[colon + 1..].trim_start();
    let value_start = after_colon.strip_prefix('"')?;
    let value_end = value_start.find('"')?;
    let value = value_start[..value_end].trim();
    if value.is_empty() {
        None
    } else {
        Some(value.to_string())
    }
}

fn response_task_id_from_text(text: &str) -> Option<String> {
    if let Ok(value) = serde_json::from_str::<Value>(text) {
        if let Some(task_id) = response_task_id(&value) {
            return Some(task_id.to_string());
        }
    }

    ["task_id", "taskId", "generation_id", "generationId", "id"]
        .iter()
        .find_map(|key| json_string_field_from_text(text, key))
}

fn parse_json_response(url: &str, text: &str) -> Result<Value> {
    serde_json::from_str(text).map_err(|err| {
        anyhow!(
            "{} returned invalid JSON: {} body={}",
            url,
            err,
            redact_body_preview(text, 2000)
        )
    })
}

fn error_diagnostics(err: &anyhow::Error) -> String {
    let mut details = vec![format!(
        "display={}",
        compact_response_preview(&err.to_string(), 1000)
    )];
    if let Some(reqwest_error) = err.downcast_ref::<reqwest::Error>() {
        details.push(format!(
            "reqwest={{timeout:{}, connect:{}, request:{}, body:{}, decode:{}, status:{}, url:{}}}",
            reqwest_error.is_timeout(),
            reqwest_error.is_connect(),
            reqwest_error.is_request(),
            reqwest_error.is_body(),
            reqwest_error.is_decode(),
            reqwest_error
                .status()
                .map(|status| status.as_u16().to_string())
                .unwrap_or_else(|| "none".to_string()),
            reqwest_error
                .url()
                .map(|url| redact_url(url.as_str()))
                .unwrap_or_else(|| "none".to_string())
        ));
        let mut source = reqwest_error.source();
        let mut source_index = 0usize;
        while let Some(item) = source {
            source_index += 1;
            details.push(format!(
                "source{}={}",
                source_index,
                compact_response_preview(&item.to_string(), 1000)
            ));
            source = item.source();
            if source_index >= 6 {
                break;
            }
        }
    } else {
        for (source_index, item) in err.chain().skip(1).take(6).enumerate() {
            details.push(format!(
                "source{}={}",
                source_index + 1,
                compact_response_preview(&item.to_string(), 1000)
            ));
        }
    }
    details.join(" | ")
}

fn legacy_error_diagnostics(err: &anyhow::Error) -> String {
    let mut details = vec![format!(
        "display={}",
        compact_response_preview(&err.to_string(), 1000)
    )];
    if let Some(reqwest_error) = err.downcast_ref::<reqwest_legacy::Error>() {
        details.push(format!(
            "reqwest011={{timeout:{}, connect:{}, request:{}, body:{}, decode:{}, status:{}, url:{}}}",
            reqwest_error.is_timeout(),
            reqwest_error.is_connect(),
            reqwest_error.is_request(),
            reqwest_error.is_body(),
            reqwest_error.is_decode(),
            reqwest_error
                .status()
                .map(|status| status.as_u16().to_string())
                .unwrap_or_else(|| "none".to_string()),
            reqwest_error
                .url()
                .map(|url| redact_url(url.as_str()))
                .unwrap_or_else(|| "none".to_string())
        ));
        let mut source = reqwest_error.source();
        let mut source_index = 0usize;
        while let Some(item) = source {
            source_index += 1;
            details.push(format!(
                "source{}={}",
                source_index,
                compact_response_preview(&item.to_string(), 1000)
            ));
            source = item.source();
            if source_index >= 6 {
                break;
            }
        }
    } else {
        for (source_index, item) in err.chain().skip(1).take(6).enumerate() {
            details.push(format!(
                "source{}={}",
                source_index + 1,
                compact_response_preview(&item.to_string(), 1000)
            ));
        }
    }
    details.join(" | ")
}

fn legacy_header_value(headers: &reqwest_legacy::header::HeaderMap, key: &str) -> String {
    headers
        .get(key)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_string()
}

fn legacy_response_header_summary(headers: &reqwest_legacy::header::HeaderMap) -> String {
    let content_type = legacy_header_value(headers, "content-type");
    let content_length = legacy_header_value(headers, "content-length");
    let request_id = legacy_header_value(headers, "x-request-id");
    let task_id = legacy_header_value(headers, "x-task-id");
    format!(
        "contentType={} contentLength={} xRequestId={} xTaskId={}",
        if content_type.is_empty() {
            "-"
        } else {
            &content_type
        },
        if content_length.is_empty() {
            "-"
        } else {
            &content_length
        },
        if request_id.is_empty() {
            "-"
        } else {
            &request_id
        },
        if task_id.is_empty() { "-" } else { &task_id }
    )
}

async fn read_legacy_response_text(
    job_control: &JobControl,
    response: reqwest_legacy::Response,
) -> Result<(String, Option<String>)> {
    let mut body = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        ensure_not_canceled(job_control)?;
        let bytes = match chunk {
            Ok(bytes) => bytes,
            Err(err) => {
                let message = format!(
                    "response body read failed after {} bytes: {}",
                    body.len(),
                    err
                );
                return Ok((String::from_utf8_lossy(&body).to_string(), Some(message)));
            }
        };
        body.extend_from_slice(&bytes);
    }
    Ok((String::from_utf8_lossy(&body).to_string(), None))
}

pub fn ensure_not_canceled(job_control: &JobControl) -> Result<()> {
    if job_control
        .cancel
        .load(std::sync::atomic::Ordering::Relaxed)
    {
        return Err(anyhow!("request canceled"));
    }
    Ok(())
}

pub async fn run_with_cancel<T, F>(job_control: &JobControl, future: F) -> Result<T>
where
    F: Future<Output = Result<T, reqwest::Error>>,
{
    let cancel = job_control.notify.notified();
    pin_mut!(cancel);
    pin_mut!(future);
    match select(cancel, future).await {
        Either::Left(_) => Err(anyhow!("request canceled")),
        Either::Right((result, _)) => result.map_err(anyhow::Error::from),
    }
}

async fn run_legacy_with_cancel<T, F>(job_control: &JobControl, future: F) -> Result<T>
where
    F: Future<Output = Result<T, reqwest_legacy::Error>>,
{
    let cancel = job_control.notify.notified();
    pin_mut!(cancel);
    pin_mut!(future);
    match select(cancel, future).await {
        Either::Left(_) => Err(anyhow!("request canceled")),
        Either::Right((result, _)) => result.map_err(anyhow::Error::from),
    }
}

async fn sleep_with_cancel(job_control: &JobControl, duration: Duration) -> Result<()> {
    let cancel = job_control.notify.notified();
    let sleep = tokio::time::sleep(duration);
    pin_mut!(cancel);
    pin_mut!(sleep);
    match select(cancel, sleep).await {
        Either::Left(_) => Err(anyhow!("request canceled")),
        Either::Right(_) => Ok(()),
    }
}

async fn post_json_with_retry_attempts_impl(
    client: &Client,
    job_control: &JobControl,
    url: &str,
    request_id: &str,
    body: &Value,
    auth: Option<&str>,
    max_attempts: usize,
    retry_network_errors: bool,
) -> Result<Value> {
    let mut last_error = String::new();
    let mut debug_history = Vec::<String>::new();
    let attempts = max_attempts.clamp(1, INNER_RETRY_ATTEMPTS);
    for attempt in 1..=attempts {
        ensure_not_canceled(job_control)?;
        let attempt_started_at = Instant::now();
        job_control.emit_api_debug(format!(
            "[{}] http-json-request-start attempt={}/{} method=POST url={} body={}",
            request_id,
            attempt,
            attempts,
            redact_url(url),
            json_body_preview(body)
        ));
        let mut req = client
            .post(url)
            .json(body)
            .timeout(Duration::from_secs(IMAGE_SUBMIT_REQUEST_TIMEOUT_SECS));
        if let Some(token) = auth {
            req = req.bearer_auth(token);
        }
        let response = run_with_cancel(job_control, req.send()).await;
        match response {
            Ok(res) => {
                let headers_elapsed_ms = attempt_started_at.elapsed().as_millis();
                let body_started_at = Instant::now();
                let status = res.status().as_u16();
                let text = res.text().await.unwrap_or_default();
                let body_elapsed_ms = body_started_at.elapsed().as_millis();
                let total_elapsed_ms = attempt_started_at.elapsed().as_millis();
                job_control.emit_api_debug(format!(
                    "[{}] http-json-response attempt={}/{} status={} url={} headersElapsedMs={} bodyReadElapsedMs={} totalElapsedMs={} bytes={} body={}",
                    request_id,
                    attempt,
                    attempts,
                    status,
                    redact_url(url),
                    headers_elapsed_ms,
                    body_elapsed_ms,
                    total_elapsed_ms,
                    text.len(),
                    redact_body_preview(&text, 5000)
                ));
                if status >= 200 && status < 300 {
                    let parse_started_at = Instant::now();
                    let parsed = parse_json_response(url, &text);
                    job_control.emit_api_debug(format!(
                        "[{}] http-json-parse-complete attempt={}/{} elapsedMs={} ok={}",
                        request_id,
                        attempt,
                        attempts,
                        parse_started_at.elapsed().as_millis(),
                        parsed.is_ok()
                    ));
                    if !debug_history.is_empty() {
                        log::warn!(
                            "[{}] request succeeded after retries: {}",
                            request_id,
                            debug_history.join(" | ")
                        );
                    }
                    return parsed;
                }
                last_error = format!("{} -> {}: {}", redact_url(url), status, text);
                debug_history.push(format!(
                    "attempt={}/{} status={} body={}",
                    attempt,
                    attempts,
                    status,
                    redact_body_preview(&text, 2000)
                ));
                if let Ok(value) = serde_json::from_str::<Value>(&text) {
                    if let Some(task_id) = response_task_id(&value) {
                        job_control.emit_api_debug(format!(
                            "[{}] http-json-error-with-task-id attempt={}/{} status={} url={} taskId={} action=poll-without-resubmit",
                            request_id,
                            attempt,
                            attempts,
                            status,
                            redact_url(url),
                            task_id
                        ));
                        return Ok(value);
                    }
                }
                if RETRYABLE_STATUS_CODES.contains(&status) && attempt < attempts {
                    log::warn!(
                        "[{}] retryable status {} from {}, retry {}/{} in {}s",
                        request_id,
                        status,
                        url,
                        attempt,
                        attempts,
                        INNER_RETRY_DELAY_SECS
                    );
                    sleep_with_cancel(job_control, Duration::from_secs(INNER_RETRY_DELAY_SECS))
                        .await?;
                    continue;
                }
                return Err(anyhow!(
                    "{}\n[ProviderRetryDebug]\n{}",
                    last_error,
                    debug_history.join("\n")
                ));
            }
            Err(err) => {
                let elapsed_ms = attempt_started_at.elapsed().as_millis();
                let detail = error_diagnostics(&err);
                last_error = format!("{} request failed: {}", redact_url(url), err);
                debug_history.push(format!(
                    "attempt={}/{} network_error={} elapsedMs={} detail={}",
                    attempt,
                    attempts,
                    compact_response_preview(&err.to_string(), 2000),
                    elapsed_ms,
                    detail
                ));
                job_control.emit_api_debug(format!(
                    "[{}] http-json-network-error attempt={}/{} url={} elapsedMs={} error={} detail={}",
                    request_id,
                    attempt,
                    attempts,
                    redact_url(url),
                    elapsed_ms,
                    compact_response_preview(&err.to_string(), 2000),
                    detail
                ));
                if retry_network_errors && attempt < attempts {
                    if last_error.contains("request canceled") {
                        return Err(anyhow!(last_error));
                    }
                    log::warn!(
                        "[{}] request error from {}, retry {}/{} in {}s: {}",
                        request_id,
                        url,
                        attempt,
                        attempts,
                        INNER_RETRY_DELAY_SECS,
                        last_error
                    );
                    sleep_with_cancel(job_control, Duration::from_secs(INNER_RETRY_DELAY_SECS))
                        .await?;
                    continue;
                }
            }
        }
    }
    Err(anyhow!(
        "{}\n[ProviderRetryDebug]\n{}",
        last_error,
        debug_history.join("\n")
    ))
}

pub async fn post_json_with_retry_attempts(
    client: &Client,
    job_control: &JobControl,
    url: &str,
    request_id: &str,
    body: &Value,
    auth: Option<&str>,
    max_attempts: usize,
) -> Result<Value> {
    post_json_with_retry_attempts_impl(
        client,
        job_control,
        url,
        request_id,
        body,
        auth,
        max_attempts,
        true,
    )
    .await
}

pub async fn post_image_json_with_retry_attempts(
    client: &Client,
    job_control: &JobControl,
    url: &str,
    request_id: &str,
    body: &Value,
    auth: Option<&str>,
    max_attempts: usize,
) -> Result<Value> {
    post_json_with_retry_attempts_impl(
        client,
        job_control,
        url,
        request_id,
        body,
        auth,
        max_attempts,
        false,
    )
    .await
}

pub async fn post_multipart_bytes_with_legacy_reqwest(
    job_control: &JobControl,
    url: &str,
    request_id: &str,
    body: Vec<u8>,
    content_type: String,
    auth: &str,
    max_attempts: usize,
) -> Result<Value> {
    let mut last_error = String::new();
    let mut debug_history = Vec::<String>::new();
    let attempts = max_attempts.clamp(1, INNER_RETRY_ATTEMPTS);
    for attempt in 1..=attempts {
        ensure_not_canceled(job_control)?;
        let attempt_started_at = Instant::now();
        job_control.emit_api_debug(format!(
            "[{}] http-multipart-request-start attempt={}/{} method=POST url={} body=multipart/form-data transport=reqwest011-manual-body timeout={}s bodyBytes={}",
            request_id,
            attempt,
            attempts,
            redact_url(url),
            IMAGE_SUBMIT_REQUEST_TIMEOUT_SECS,
            body.len()
        ));
        let request_client = build_legacy_multipart_submit_client()?;
        let response = run_legacy_with_cancel(
            job_control,
            request_client
                .post(url)
                .header("Authorization", format!("Bearer {}", auth))
                .header("Accept", "application/json")
                .header("Content-Type", content_type.clone())
                .body(body.clone())
                .timeout(Duration::from_secs(IMAGE_SUBMIT_REQUEST_TIMEOUT_SECS))
                .send(),
        )
        .await;

        match response {
            Ok(res) => {
                let headers_elapsed_ms = attempt_started_at.elapsed().as_millis();
                let status = res.status().as_u16();
                let header_summary = legacy_response_header_summary(res.headers());
                let header_task_id = legacy_header_value(res.headers(), "x-task-id");
                job_control.emit_api_debug(format!(
                    "[{}] http-multipart-response-headers attempt={}/{} status={} url={} headersElapsedMs={} {}",
                    request_id,
                    attempt,
                    attempts,
                    status,
                    redact_url(url),
                    headers_elapsed_ms,
                    header_summary
                ));
                let body_started_at = Instant::now();
                let (text, body_read_error) = read_legacy_response_text(job_control, res).await?;
                let body_elapsed_ms = body_started_at.elapsed().as_millis();
                let total_elapsed_ms = attempt_started_at.elapsed().as_millis();
                if let Some(body_error) = body_read_error {
                    let rescued_task_id = if !header_task_id.trim().is_empty() {
                        Some(header_task_id.clone())
                    } else {
                        response_task_id_from_text(&text)
                    };
                    job_control.emit_api_debug(format!(
                        "[{}] http-multipart-response-body-error attempt={}/{} status={} url={} headersElapsedMs={} bodyReadElapsedMs={} totalElapsedMs={} partialBytes={} partialBody={} error={} rescuedTaskId={}",
                        request_id,
                        attempt,
                        attempts,
                        status,
                        redact_url(url),
                        headers_elapsed_ms,
                        body_elapsed_ms,
                        total_elapsed_ms,
                        text.len(),
                        redact_body_preview(&text, 5000),
                        compact_response_preview(&body_error, 2000),
                        rescued_task_id.as_deref().unwrap_or("-")
                    ));
                    if let Some(task_id) = rescued_task_id {
                        return Ok(json!({ "task_id": task_id }));
                    }
                    last_error = format!(
                        "{} response body read failed: {}",
                        redact_url(url),
                        body_error
                    );
                    debug_history.push(format!(
                        "attempt={}/{} status={} body_read_error={} detail={}",
                        attempt,
                        attempts,
                        status,
                        compact_response_preview(&body_error, 2000),
                        "partial response did not contain task id"
                    ));
                    return Err(anyhow!(
                        "{}\n[ProviderRetryDebug]\n{}",
                        last_error,
                        debug_history.join("\n")
                    ));
                }
                job_control.emit_api_debug(format!(
                    "[{}] http-multipart-response-body attempt={}/{} status={} bytes={} url={} headersElapsedMs={} bodyReadElapsedMs={} totalElapsedMs={} body={}",
                    request_id,
                    attempt,
                    attempts,
                    status,
                    text.len(),
                    redact_url(url),
                    headers_elapsed_ms,
                    body_elapsed_ms,
                    total_elapsed_ms,
                    redact_body_preview(&text, 5000)
                ));
                if status >= 200 && status < 300 {
                    let parse_started_at = Instant::now();
                    let parsed = parse_json_response(url, &text);
                    job_control.emit_api_debug(format!(
                        "[{}] http-multipart-parse-complete attempt={}/{} elapsedMs={} ok={}",
                        request_id,
                        attempt,
                        attempts,
                        parse_started_at.elapsed().as_millis(),
                        parsed.is_ok()
                    ));
                    return parsed;
                }
                last_error = format!("{} -> {}: {}", redact_url(url), status, text);
                debug_history.push(format!(
                    "attempt={}/{} status={} body={}",
                    attempt,
                    attempts,
                    status,
                    redact_body_preview(&text, 2000)
                ));
                if let Ok(value) = serde_json::from_str::<Value>(&text) {
                    if let Some(task_id) = response_task_id(&value) {
                        job_control.emit_api_debug(format!(
                            "[{}] http-multipart-error-with-task-id attempt={}/{} status={} url={} taskId={} action=poll-without-resubmit",
                            request_id,
                            attempt,
                            attempts,
                            status,
                            redact_url(url),
                            task_id
                        ));
                        return Ok(value);
                    }
                }
                if RETRYABLE_STATUS_CODES.contains(&status) && attempt < attempts {
                    sleep_with_cancel(job_control, Duration::from_secs(INNER_RETRY_DELAY_SECS))
                        .await?;
                    continue;
                }
                return Err(anyhow!(
                    "{}\n[ProviderRetryDebug]\n{}",
                    last_error,
                    debug_history.join("\n")
                ));
            }
            Err(err) => {
                let elapsed_ms = attempt_started_at.elapsed().as_millis();
                let detail = legacy_error_diagnostics(&err);
                last_error = format!("{} multipart request failed: {}", redact_url(url), err);
                debug_history.push(format!(
                    "attempt={}/{} network_error={} elapsedMs={} detail={}",
                    attempt,
                    attempts,
                    compact_response_preview(&err.to_string(), 2000),
                    elapsed_ms,
                    detail
                ));
                job_control.emit_api_debug(format!(
                    "[{}] http-multipart-network-error attempt={}/{} url={} elapsedMs={} error={} detail={}",
                    request_id,
                    attempt,
                    attempts,
                    redact_url(url),
                    elapsed_ms,
                    compact_response_preview(&err.to_string(), 2000),
                    detail
                ));
                if last_error.contains("request canceled") {
                    return Err(anyhow!(last_error));
                }
                job_control.emit_api_debug(format!(
                    "[{}] http-multipart-network-error-final attempt={}/{} url={} elapsedMs={} reason=ambiguous-submit-not-retried action=cannot-poll-without-task-id",
                    request_id,
                    attempt,
                    attempts,
                    redact_url(url),
                    elapsed_ms
                ));
                return Err(anyhow!(
                    "{}\n[ProviderRetryDebug]\n{}",
                    last_error,
                    debug_history.join("\n")
                ));
            }
        }
    }
    Err(anyhow!(
        "{}\n[ProviderRetryDebug]\n{}",
        last_error,
        debug_history.join("\n")
    ))
}

#[cfg(test)]
mod tests {
    use super::{
        response_task_id, response_task_id_from_text, IMAGE_CREATE_RETRY_ATTEMPTS,
        RETRYABLE_STATUS_CODES,
    };
    use serde_json::json;

    #[test]
    fn image_create_retry_policy_uses_three_submit_attempts() {
        assert_eq!(IMAGE_CREATE_RETRY_ATTEMPTS, 3);
    }

    #[test]
    fn image_create_retry_policy_includes_gateway_and_rate_limit_codes() {
        for status in [408, 429, 500, 502, 503, 504, 520, 521, 522, 524] {
            assert!(RETRYABLE_STATUS_CODES.contains(&status));
        }
    }

    #[test]
    fn retry_guard_detects_task_id_before_resubmit() {
        assert_eq!(
            response_task_id(&json!({"task_id": "task_1"})),
            Some("task_1")
        );
        assert_eq!(
            response_task_id(&json!({"data": {"generationId": "gen_2"}})),
            Some("gen_2")
        );
        assert_eq!(response_task_id(&json!({"error": "upstream busy"})), None);
    }

    #[test]
    fn retry_guard_rescues_task_id_from_partial_json_text() {
        assert_eq!(
            response_task_id_from_text(r#"{"status":"processing","task_id":"task_1","data":"#),
            Some("task_1".to_string())
        );
        assert_eq!(
            response_task_id_from_text(r#"{"data":{"generationId":"gen_2"}"#),
            Some("gen_2".to_string())
        );
        assert_eq!(
            response_task_id_from_text(r#"{"status":"processing"}"#),
            None
        );
    }
}

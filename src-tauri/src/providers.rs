use anyhow::{anyhow, Result};
use futures::StreamExt;
use reqwest::Client;
use serde_json::{json, Value};

use crate::engine::JobControl;
use crate::job_types::{ImageBatchRequest, TextGenerationRequest};

mod gemini_image;
mod gpt_image;
mod http_retry;
pub(crate) mod image_inputs;
mod image_task;
mod openai_image;
mod text_response;

use gemini_image::generate_gemini_images;
use gpt_image::generate_gpt_images;
use http_retry::{
    ensure_not_canceled, post_json_with_retry_attempts, redact_url, run_with_cancel,
    INNER_RETRY_ATTEMPTS,
};
use image_inputs::resolve_request_images_with_debug;
pub(crate) use image_task::{poll_image_task_once, ImageProviderOutcome};
use openai_image::generate_openai_compatible_images;
use text_response::{extract_gemini_text, extract_openai_text, summarize_text_response};

pub(crate) use http_retry::{IMAGE_CREATE_RETRY_ATTEMPTS, IMAGE_SUBMIT_REQUEST_TIMEOUT_SECS};

pub(crate) fn is_gemini_model(model: &str) -> bool {
    let trimmed = model.trim();
    resolve_mapped_model_name(trimmed)
        .to_lowercase()
        .starts_with("gemini")
        || trimmed.contains("文字模型-全能")
        || trimmed.contains("图片-全能模型")
}

pub(crate) fn is_gpt_image_model(model: &str) -> bool {
    let trimmed = model.trim();
    resolve_mapped_model_name(trimmed)
        .to_lowercase()
        .starts_with("gpt")
        || trimmed.contains("图片模型-海报模型")
}

pub(crate) fn resolve_mapped_model_name(model: &str) -> &str {
    model.trim()
}

pub(crate) fn strip_image_resolution_suffix(model: &str) -> &str {
    let trimmed = model.trim();
    trimmed
        .strip_suffix("-2K")
        .or_else(|| trimmed.strip_suffix("-2k"))
        .or_else(|| trimmed.strip_suffix("-4K"))
        .or_else(|| trimmed.strip_suffix("-4k"))
        .unwrap_or(trimmed)
}

pub(crate) fn resolve_image_model_for_resolution(model: &str, resolution: &str) -> String {
    let base = strip_image_resolution_suffix(resolve_mapped_model_name(model));
    let normalized_resolution = resolution.trim().to_uppercase();
    if normalized_resolution == "2K" || normalized_resolution == "4K" {
        format!("{}-{}", base, normalized_resolution)
    } else {
        base.to_string()
    }
}

pub(crate) fn normalize_endpoint(endpoint: &str) -> String {
    let trimmed = endpoint.trim().trim_end_matches('/');
    let base = trimmed
        .strip_suffix("/chat/completions")
        .unwrap_or(trimmed)
        .trim_end_matches('/');
    if is_chaojizhiti_endpoint(base) && !base.ends_with("/v1") {
        format!("{}/v1/chat/completions", base)
    } else {
        format!("{}/chat/completions", base)
    }
}

fn normalize_base_endpoint(endpoint: &str) -> String {
    endpoint
        .trim()
        .trim_end_matches('/')
        .trim_end_matches("/chat/completions")
        .to_string()
}

fn is_chaojizhiti_endpoint(endpoint: &str) -> bool {
    let base = normalize_base_endpoint(endpoint);
    let parsed =
        reqwest::Url::parse(&base).or_else(|_| reqwest::Url::parse(&format!("https://{}", base)));
    parsed
        .ok()
        .and_then(|url| url.host_str().map(|host| host.to_ascii_lowercase()))
        .map(|host| host == "chaojizhiti.com" || host.ends_with(".chaojizhiti.com"))
        .unwrap_or(false)
}

pub(crate) fn build_gpt_image_urls(endpoint: &str, path: &str) -> Vec<String> {
    let base = normalize_base_endpoint(endpoint);
    if is_chaojizhiti_endpoint(&base) {
        return vec![format!(
            "{}/v1/images/{}",
            base.trim_end_matches("/v1"),
            path
        )];
    }
    if base.ends_with("/v1") {
        return vec![format!("{}/images/{}", base, path)];
    }
    vec![
        format!("{}/v1/images/{}", base, path),
        format!("{}/images/{}", base, path),
    ]
}

pub(crate) fn should_try_next_gpt_image_endpoint(error: &str) -> bool {
    let normalized = error.to_ascii_lowercase();
    if [408, 429, 500, 502, 503, 504, 520, 521, 522, 524]
        .iter()
        .any(|status| {
            normalized.contains(&format!("-> {}:", status))
                || normalized.contains(&format!("status={}", status))
        })
    {
        return false;
    }
    normalized.contains("-> 404:")
        || normalized.contains("-> 405:")
        || normalized.contains("-> 415:")
        || normalized.contains("<!doctype")
        || normalized.contains("<html")
}

pub(crate) fn normalize_gemini_endpoint(endpoint: &str, model: &str, api_key: &str) -> String {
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

fn normalize_gemini_stream_endpoint(endpoint: &str, model: &str, api_key: &str) -> String {
    let base_url = normalize_gemini_endpoint(endpoint, model, api_key)
        .replace(":generateContent", ":streamGenerateContent");
    if base_url.contains("alt=sse") {
        base_url
    } else if base_url.contains('?') {
        format!("{}&alt=sse", base_url)
    } else {
        format!("{}?alt=sse", base_url)
    }
}

pub async fn submit_images_for_prompt(
    client: &Client,
    job_control: &JobControl,
    request_id: &str,
    request: &ImageBatchRequest,
    prompt: &str,
) -> Result<ImageProviderOutcome> {
    if is_gemini_model(&request.image_model) {
        return generate_gemini_images(client, job_control, request_id, request, prompt).await;
    }

    if is_gpt_image_model(&request.image_model) {
        return generate_gpt_images(client, job_control, request_id, request, prompt).await;
    }

    generate_openai_compatible_images(client, job_control, request_id, request, prompt).await
}

pub(crate) fn resolve_fixed_image_size(
    aspect_ratio: &str,
    resolution: &str,
) -> Result<&'static str> {
    match (aspect_ratio, resolution) {
        ("1:1", "1K") => Ok("1024x1024"),
        ("1:1", "2K") => Ok("2048x2048"),
        ("1:1", "4K") => Ok("2880x2880"),
        ("4:5", "1K") => Ok("1024x1280"),
        ("4:5", "2K") => Ok("1600x2000"),
        ("4:5", "4K") => Ok("2560x3200"),
        ("5:4", "1K") => Ok("1280x1024"),
        ("5:4", "2K") => Ok("2000x1600"),
        ("5:4", "4K") => Ok("3200x2560"),
        ("3:4", "1K") => Ok("768x1024"),
        ("3:4", "2K") => Ok("1440x1920"),
        ("3:4", "4K") => Ok("2448x3264"),
        ("4:3", "1K") => Ok("1024x768"),
        ("4:3", "2K") => Ok("2048x1536"),
        ("4:3", "4K") => Ok("3264x2448"),
        ("2:3", "1K") => Ok("1024x1536"),
        ("2:3", "2K") => Ok("1344x2016"),
        ("2:3", "4K") => Ok("2336x3504"),
        ("3:2", "1K") => Ok("1536x1024"),
        ("3:2", "2K") => Ok("2016x1344"),
        ("3:2", "4K") => Ok("3504x2336"),
        ("9:16", "1K") => Ok("720x1280"),
        ("9:16", "2K") => Ok("1152x2048"),
        ("9:16", "4K") => Ok("2160x3840"),
        ("16:9", "1K") => Ok("1280x720"),
        ("16:9", "2K") => Ok("2048x1152"),
        ("16:9", "4K") => Ok("3840x2160"),
        ("21:9", "1K") => Ok("1344x576"),
        ("21:9", "2K") => Ok("2352x1008"),
        ("21:9", "4K") => Ok("3696x1584"),
        ("9:21", "1K") => Ok("576x1344"),
        ("9:21", "2K") => Ok("1008x2352"),
        ("9:21", "4K") => Ok("1632x3808"),
        _ => Err(anyhow!(
            "unsupported fixed image size for aspect ratio {} and resolution {}",
            aspect_ratio,
            resolution
        )),
    }
}

pub fn resolve_request_debug_summary(request: &ImageBatchRequest) -> String {
    let provider_image_model =
        resolve_image_model_for_resolution(&request.image_model, &request.resolution);
    if is_gemini_model(&request.image_model) {
        return format!(
      "provider=gemini-native model={} generationMode={} outputCount={} aspectRatio={} resolution={} imageConfig.imageSize={} imageConfig.aspectRatio={}",
      provider_image_model,
      request.generation_mode,
      request.output_count.unwrap_or(1),
      request.aspect_ratio,
      request.resolution,
      request.resolution,
      request.aspect_ratio
    );
    }

    if is_gpt_image_model(&request.image_model) {
        let size = match resolve_fixed_image_size(&request.aspect_ratio, &request.resolution) {
            Ok(size) => size.to_string(),
            Err(_) => "UNSUPPORTED".to_string(),
        };
        let mode = if !request.product_images.is_empty()
            || !request.reference_images.is_empty()
            || !request.product_image_paths.is_empty()
            || !request.reference_image_paths.is_empty()
        {
            "edits"
        } else {
            "generations"
        };
        return format!(
      "provider=gpt-image model={} mode={} generationMode={} outputCount={} aspectRatio={} resolution={} resolvedSize={} quality={} outputFormat={}",
      provider_image_model,
      mode,
      request.generation_mode,
      request.output_count.unwrap_or(1),
      request.aspect_ratio,
      request.resolution,
      size,
      request.image_quality,
      request.image_output_format
    );
    }

    format!(
    "provider=openai-compatible model={} generationMode={} outputCount={} aspectRatio={} resolution={} requestedSize={} quality={} outputFormat={}",
    provider_image_model,
    request.generation_mode,
    request.output_count.unwrap_or(1),
    request.aspect_ratio,
    request.resolution,
    resolve_fixed_image_size(&request.aspect_ratio, &request.resolution).unwrap_or("UNSUPPORTED"),
    request.image_quality,
    request.image_output_format
  )
}

#[cfg(test)]
mod tests {
    use super::{build_gpt_image_urls, normalize_endpoint, should_try_next_gpt_image_endpoint};

    #[test]
    fn chaojizhiti_openai_compatible_requests_use_v1_chat_endpoint() {
        assert_eq!(
            normalize_endpoint("https://key.chaojizhiti.com"),
            "https://key.chaojizhiti.com/v1/chat/completions"
        );
        assert_eq!(
            normalize_endpoint("https://key.chaojizhiti.com/chat/completions"),
            "https://key.chaojizhiti.com/v1/chat/completions"
        );
        assert_eq!(
            normalize_endpoint("https://key.chaojizhiti.com/v1/chat/completions"),
            "https://key.chaojizhiti.com/v1/chat/completions"
        );
    }

    #[test]
    fn gpt_image_urls_prioritize_v1_edits_and_generations() {
        assert_eq!(
            build_gpt_image_urls("https://api.example.com", "edits"),
            vec![
                "https://api.example.com/v1/images/edits".to_string(),
                "https://api.example.com/images/edits".to_string(),
            ]
        );
        assert_eq!(
            build_gpt_image_urls("https://api.example.com", "generations"),
            vec![
                "https://api.example.com/v1/images/generations".to_string(),
                "https://api.example.com/images/generations".to_string(),
            ]
        );
    }

    #[test]
    fn gpt_image_urls_do_not_duplicate_v1_base() {
        assert_eq!(
            build_gpt_image_urls("https://api.example.com/v1", "edits"),
            vec!["https://api.example.com/v1/images/edits".to_string()]
        );
    }

    #[test]
    fn gpt_image_urls_use_v1_images_for_fixed_chaojizhiti_domain() {
        assert_eq!(
            build_gpt_image_urls("https://demo.chaojizhiti.com", "edits"),
            vec!["https://demo.chaojizhiti.com/v1/images/edits".to_string()]
        );
        assert_eq!(
            build_gpt_image_urls("https://demo.chaojizhiti.com/v1", "generations"),
            vec!["https://demo.chaojizhiti.com/v1/images/generations".to_string()]
        );
    }

    #[test]
    fn gpt_image_endpoint_fallback_ignores_retryable_html_statuses() {
        assert!(!should_try_next_gpt_image_endpoint(
            "https://api.example.com/images/edits -> 502: <html>gateway timeout</html>"
        ));
        assert!(!should_try_next_gpt_image_endpoint(
            "https://api.example.com/images/edits status=504 body=<!doctype html>"
        ));
    }

    #[test]
    fn gpt_image_endpoint_fallback_still_allows_endpoint_mismatch() {
        assert!(should_try_next_gpt_image_endpoint(
            "https://api.example.com/images/edits -> 404: <html>not found</html>"
        ));
        assert!(should_try_next_gpt_image_endpoint(
            "https://api.example.com/images/edits -> 415: unsupported media type"
        ));
    }
}

pub async fn generate_text_for_prompt(
    client: &Client,
    job_control: &JobControl,
    request_id: &str,
    request: &TextGenerationRequest,
) -> Result<String> {
    if is_gemini_model(&request.text_model) {
        return generate_gemini_text(client, job_control, request_id, request).await;
    }
    generate_openai_compatible_text(client, job_control, request_id, request).await
}

pub async fn generate_text_for_prompt_streaming<F>(
    client: &Client,
    job_control: &JobControl,
    request_id: &str,
    request: &TextGenerationRequest,
    mut on_delta: F,
) -> Result<String>
where
    F: FnMut(String) + Send,
{
    if is_gemini_model(&request.text_model) && request.stream.unwrap_or(false) {
        return generate_gemini_text_streaming(client, job_control, request_id, request, on_delta)
            .await;
    }
    if !request.stream.unwrap_or(false) {
        let text = generate_text_for_prompt(client, job_control, request_id, request).await?;
        if !text.is_empty() {
            on_delta(text.clone());
        }
        return Ok(text);
    }
    generate_openai_compatible_text_streaming(client, job_control, request_id, request, on_delta)
        .await
}

fn apply_common_text_params(
    body: &mut Value,
    request: &TextGenerationRequest,
    include_stream: bool,
) {
    if let Some(map) = body.as_object_mut() {
        map.insert(
            "temperature".to_string(),
            json!(request.temperature.unwrap_or(0.7)),
        );
        if let Some(top_p) = request.top_p {
            map.insert("top_p".to_string(), json!(top_p));
        }
        if let Some(presence_penalty) = request.presence_penalty {
            map.insert("presence_penalty".to_string(), json!(presence_penalty));
        }
        if let Some(frequency_penalty) = request.frequency_penalty {
            map.insert("frequency_penalty".to_string(), json!(frequency_penalty));
        }
        if let Some(seed) = request.seed {
            map.insert("seed".to_string(), json!(seed));
        }
        if include_stream {
            map.insert("stream".to_string(), json!(true));
        }
        if request.thinking_enabled.unwrap_or(false) {
            map.insert("reasoning_effort".to_string(), json!("medium"));
            if let Some(budget) = request.thinking_budget {
                map.insert("thinking_budget".to_string(), json!(budget));
            }
        }
    }
}

fn build_openai_text_content(request: &TextGenerationRequest) -> Result<Vec<Value>> {
    let product_images = resolve_request_images_with_debug(
        &request.product_images,
        &request.product_image_paths,
        &request.label_mode,
        "产品图",
        None,
        "",
        "text-product",
    )?;
    let reference_images = resolve_request_images_with_debug(
        &request.reference_images,
        &request.reference_image_paths,
        &request.label_mode,
        "参考图",
        None,
        "",
        "text-reference",
    )?;

    let mut content = vec![json!({"type":"text","text": request.prompt})];
    for image in product_images.iter().take(3) {
        content.push(json!({"type":"image_url","image_url":{"url": image}}));
    }
    for image in reference_images.iter().take(3) {
        content.push(json!({"type":"image_url","image_url":{"url": image}}));
    }
    Ok(content)
}

async fn generate_gemini_text(
    client: &Client,
    job_control: &JobControl,
    request_id: &str,
    request: &TextGenerationRequest,
) -> Result<String> {
    let request_url =
        normalize_gemini_endpoint(&request.endpoint, &request.text_model, &request.api_key);
    let product_images = resolve_request_images_with_debug(
        &request.product_images,
        &request.product_image_paths,
        &request.label_mode,
        "产品图",
        Some(job_control),
        request_id,
        "text-product",
    )?;
    let reference_images = resolve_request_images_with_debug(
        &request.reference_images,
        &request.reference_image_paths,
        &request.label_mode,
        "参考图",
        Some(job_control),
        request_id,
        "text-reference",
    )?;
    let initial_text = [
        request.prompt.clone(),
        "请只输出文本提示词，不要输出解释。".to_string(),
    ]
    .into_iter()
    .filter(|part| !part.is_empty())
    .collect::<Vec<_>>()
    .join("\n\n");

    let mut parts = vec![json!({
      "text": initial_text
    })];

    if !product_images.is_empty() {
        for image in product_images.iter().take(3) {
            let normalized = crate::image_parser::normalize_image_data(image, None)?;
            let payload = normalized
                .data_url
                .split_once(";base64,")
                .map(|(_, p)| p)
                .unwrap_or_default();
            parts
                .push(json!({"inline_data": {"mime_type": normalized.mime_type, "data": payload}}));
        }
    }

    if !reference_images.is_empty() {
        for image in reference_images.iter().take(3) {
            let normalized = crate::image_parser::normalize_image_data(image, None)?;
            let payload = normalized
                .data_url
                .split_once(";base64,")
                .map(|(_, p)| p)
                .unwrap_or_default();
            parts
                .push(json!({"inline_data": {"mime_type": normalized.mime_type, "data": payload}}));
        }
    }

    let mut generation_config = json!({
      "responseModalities": ["TEXT"],
      "temperature": request.temperature.unwrap_or(0.7),
      "maxOutputTokens": request.max_tokens.unwrap_or(1000)
    });
    if let Some(top_p) = request.top_p {
        generation_config["topP"] = json!(top_p);
    }
    if request.thinking_enabled.unwrap_or(false) {
        generation_config["thinkingConfig"] = json!({
          "thinkingBudget": request.thinking_budget.unwrap_or(1024)
        });
    }

    let body = json!({
      "contents": [{"role":"user","parts": parts}],
      "generationConfig": generation_config
    });

    job_control.emit_api_debug(format!(
        "[{}] gemini-text-request endpoint={} model={} parts={} productImages={} referenceImages={} promptChars={} maxTokens={} temperature={}",
        request_id,
        redact_url(&request_url),
        request.text_model,
        body["contents"][0]["parts"].as_array().map(|items| items.len()).unwrap_or(0),
        product_images.len(),
        reference_images.len(),
        request.prompt.chars().count(),
        request.max_tokens.unwrap_or(1000),
        request.temperature.unwrap_or(0.7)
    ));

    let value = post_json_with_retry_attempts(
        client,
        job_control,
        &request_url,
        request_id,
        &body,
        None,
        request.retry_count.unwrap_or(INNER_RETRY_ATTEMPTS),
    )
    .await?;
    let text = extract_gemini_text(&value);
    if text.trim().is_empty() {
        return Err(anyhow!(
            "文字模型返回成功，但响应中没有可用文本内容：{}",
            summarize_text_response(&value)
        ));
    }
    Ok(text)
}

async fn generate_gemini_text_streaming<F>(
    client: &Client,
    job_control: &JobControl,
    request_id: &str,
    request: &TextGenerationRequest,
    mut on_delta: F,
) -> Result<String>
where
    F: FnMut(String) + Send,
{
    let request_url =
        normalize_gemini_stream_endpoint(&request.endpoint, &request.text_model, &request.api_key);
    let product_images = resolve_request_images_with_debug(
        &request.product_images,
        &request.product_image_paths,
        &request.label_mode,
        "产品图",
        Some(job_control),
        request_id,
        "stream-text-product",
    )?;
    let reference_images = resolve_request_images_with_debug(
        &request.reference_images,
        &request.reference_image_paths,
        &request.label_mode,
        "参考图",
        Some(job_control),
        request_id,
        "stream-text-reference",
    )?;
    let initial_text = [
        request.prompt.clone(),
        "请只输出最终回答，不要输出思考过程、能力清单或内部分析标题。".to_string(),
    ]
    .into_iter()
    .filter(|part| !part.is_empty())
    .collect::<Vec<_>>()
    .join("\n\n");

    let mut parts = vec![json!({ "text": initial_text })];
    if !product_images.is_empty() {
        for image in product_images.iter().take(3) {
            let normalized = crate::image_parser::normalize_image_data(image, None)?;
            let payload = normalized
                .data_url
                .split_once(";base64,")
                .map(|(_, p)| p)
                .unwrap_or_default();
            parts
                .push(json!({"inline_data": {"mime_type": normalized.mime_type, "data": payload}}));
        }
    }
    if !reference_images.is_empty() {
        for image in reference_images.iter().take(3) {
            let normalized = crate::image_parser::normalize_image_data(image, None)?;
            let payload = normalized
                .data_url
                .split_once(";base64,")
                .map(|(_, p)| p)
                .unwrap_or_default();
            parts
                .push(json!({"inline_data": {"mime_type": normalized.mime_type, "data": payload}}));
        }
    }

    let mut generation_config = json!({
      "responseModalities": ["TEXT"],
      "temperature": request.temperature.unwrap_or(0.7),
      "maxOutputTokens": request.max_tokens.unwrap_or(1000)
    });
    if let Some(top_p) = request.top_p {
        generation_config["topP"] = json!(top_p);
    }
    if request.thinking_enabled.unwrap_or(false) {
        generation_config["thinkingConfig"] = json!({
          "thinkingBudget": request.thinking_budget.unwrap_or(1024)
        });
    }

    let body = json!({
      "contents": [{"role":"user","parts": parts}],
      "generationConfig": generation_config
    });

    job_control.emit_api_debug(format!(
        "[{}] gemini-text-stream-request endpoint={} model={} parts={} productImages={} referenceImages={} promptChars={} maxTokens={}",
        request_id,
        redact_url(&request_url),
        request.text_model,
        body["contents"][0]["parts"].as_array().map(|items| items.len()).unwrap_or(0),
        product_images.len(),
        reference_images.len(),
        request.prompt.chars().count(),
        request.max_tokens.unwrap_or(1000)
    ));

    let req = client.post(&request_url).json(&body);
    ensure_not_canceled(job_control)?;
    let res = run_with_cancel(job_control, req.send()).await?;
    let status = res.status().as_u16();
    job_control.emit_api_debug(format!(
        "[{}] gemini-text-stream-response status={} endpoint={}",
        request_id,
        status,
        redact_url(&request_url)
    ));
    if !(200..300).contains(&status) {
        let text = res.text().await.unwrap_or_default();
        job_control.emit_api_debug(format!(
            "[{}] gemini-text-stream-error status={} body={}",
            request_id,
            status,
            crate::providers::http_retry::compact_response_preview(&text, 4000)
        ));
        return Err(anyhow!(
            "{} -> {}: {}",
            redact_url(&request_url),
            status,
            text
        ));
    }

    let mut stream = res.bytes_stream();
    let mut buffer = String::new();
    let mut full_text = String::new();

    while let Some(chunk) = stream.next().await {
        ensure_not_canceled(job_control)?;
        let bytes = chunk.map_err(anyhow::Error::from)?;
        buffer.push_str(&String::from_utf8_lossy(&bytes));

        while let Some(pos) = buffer.find('\n') {
            let raw_line = buffer[..pos].trim().to_string();
            buffer = buffer[pos + 1..].to_string();
            if raw_line.is_empty() || raw_line.starts_with(':') {
                continue;
            }
            let data = raw_line
                .strip_prefix("data:")
                .map(str::trim)
                .unwrap_or(raw_line.as_str());
            let Ok(value) = serde_json::from_str::<Value>(data) else {
                continue;
            };
            let delta = extract_gemini_text(&value);
            if !delta.is_empty() {
                full_text.push_str(&delta);
                on_delta(delta);
            }
        }
    }

    if !buffer.trim().is_empty() {
        let data = buffer
            .trim()
            .strip_prefix("data:")
            .map(str::trim)
            .unwrap_or(buffer.trim());
        if let Ok(value) = serde_json::from_str::<Value>(data) {
            let delta = extract_gemini_text(&value);
            if !delta.is_empty() {
                full_text.push_str(&delta);
                on_delta(delta);
            }
        }
    }

    job_control.emit_api_debug(format!(
        "[{}] gemini-text-stream-completed chars={}",
        request_id,
        full_text.chars().count()
    ));
    log::info!(
        "[{}] gemini text stream completed, chars={}",
        request_id,
        full_text.chars().count()
    );
    Ok(full_text)
}

async fn generate_openai_compatible_text(
    client: &Client,
    job_control: &JobControl,
    request_id: &str,
    request: &TextGenerationRequest,
) -> Result<String> {
    let content = build_openai_text_content(request)?;
    let mut body = json!({
      "model": request.text_model,
      "messages": [{"role":"user","content": content}],
      "max_tokens": request.max_tokens.unwrap_or(1000)
    });
    apply_common_text_params(&mut body, request, false);
    let request_url = normalize_endpoint(&request.endpoint);
    job_control.emit_api_debug(format!(
        "[{}] openai-compatible-text-request endpoint={} model={} contentParts={} productImages={} referenceImages={} promptChars={} maxTokens={} stream=false",
        request_id,
        redact_url(&request_url),
        request.text_model,
        body["messages"][0]["content"].as_array().map(|items| items.len()).unwrap_or(0),
        request.product_image_paths.len().max(request.product_images.len()),
        request.reference_image_paths.len().max(request.reference_images.len()),
        request.prompt.chars().count(),
        request.max_tokens.unwrap_or(1000)
    ));

    let value = post_json_with_retry_attempts(
        client,
        job_control,
        &request_url,
        request_id,
        &body,
        Some(&request.api_key),
        request.retry_count.unwrap_or(INNER_RETRY_ATTEMPTS),
    )
    .await?;

    let text = extract_openai_text(&value);
    if text.trim().is_empty() {
        return Err(anyhow!(
            "文字模型返回成功，但响应中没有可用文本内容：{}",
            summarize_text_response(&value)
        ));
    }
    Ok(text)
}

async fn generate_openai_compatible_text_streaming<F>(
    client: &Client,
    job_control: &JobControl,
    request_id: &str,
    request: &TextGenerationRequest,
    mut on_delta: F,
) -> Result<String>
where
    F: FnMut(String) + Send,
{
    let content = build_openai_text_content(request)?;
    let mut body = json!({
      "model": request.text_model,
      "messages": [{"role":"user","content": content}],
      "max_tokens": request.max_tokens.unwrap_or(1000)
    });
    apply_common_text_params(&mut body, request, true);
    let request_url = normalize_endpoint(&request.endpoint);
    job_control.emit_api_debug(format!(
        "[{}] openai-compatible-text-stream-request endpoint={} model={} contentParts={} productImages={} referenceImages={} promptChars={} maxTokens={}",
        request_id,
        redact_url(&request_url),
        request.text_model,
        body["messages"][0]["content"].as_array().map(|items| items.len()).unwrap_or(0),
        request.product_image_paths.len().max(request.product_images.len()),
        request.reference_image_paths.len().max(request.reference_images.len()),
        request.prompt.chars().count(),
        request.max_tokens.unwrap_or(1000)
    ));

    let req = client
        .post(&request_url)
        .json(&body)
        .bearer_auth(&request.api_key);
    ensure_not_canceled(job_control)?;
    let res = run_with_cancel(job_control, req.send()).await?;
    let status = res.status().as_u16();
    job_control.emit_api_debug(format!(
        "[{}] openai-compatible-text-stream-response status={} endpoint={}",
        request_id,
        status,
        redact_url(&request_url)
    ));
    if !(200..300).contains(&status) {
        let text = res.text().await.unwrap_or_default();
        job_control.emit_api_debug(format!(
            "[{}] openai-compatible-text-stream-error status={} body={}",
            request_id,
            status,
            crate::providers::http_retry::compact_response_preview(&text, 4000)
        ));
        return Err(anyhow!(
            "{} -> {}: {}",
            redact_url(&request_url),
            status,
            text
        ));
    }

    let mut stream = res.bytes_stream();
    let mut buffer = String::new();
    let mut full_text = String::new();

    while let Some(chunk) = stream.next().await {
        ensure_not_canceled(job_control)?;
        let bytes = chunk.map_err(anyhow::Error::from)?;
        buffer.push_str(&String::from_utf8_lossy(&bytes));

        while let Some(pos) = buffer.find('\n') {
            let raw_line = buffer[..pos].trim().to_string();
            buffer = buffer[pos + 1..].to_string();
            if raw_line.is_empty() || raw_line.starts_with(':') {
                continue;
            }
            let data = raw_line
                .strip_prefix("data:")
                .map(str::trim)
                .unwrap_or(raw_line.as_str());
            if data == "[DONE]" {
                return Ok(full_text);
            }
            let Ok(value) = serde_json::from_str::<Value>(data) else {
                continue;
            };
            let delta = value["choices"][0]["delta"]["content"]
                .as_str()
                .or_else(|| value["choices"][0]["message"]["content"].as_str())
                .unwrap_or("");
            if !delta.is_empty() {
                full_text.push_str(delta);
                on_delta(delta.to_string());
            }
        }
    }

    Ok(full_text)
}

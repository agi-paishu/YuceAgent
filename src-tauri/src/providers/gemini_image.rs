use anyhow::Result;
use reqwest::Client;
use serde_json::json;

use crate::engine::JobControl;
use crate::job_types::ImageBatchRequest;

use super::http_retry::{post_json_with_retry_attempts, redact_url, IMAGE_CREATE_RETRY_ATTEMPTS};
use super::image_inputs::{extract_images_from_response, resolve_request_images_with_debug};
use super::image_task::ImageProviderOutcome;
use super::{normalize_gemini_endpoint, resolve_image_model_for_resolution};

pub(crate) async fn generate_gemini_images(
    client: &Client,
    job_control: &JobControl,
    request_id: &str,
    request: &ImageBatchRequest,
    prompt: &str,
) -> Result<ImageProviderOutcome> {
    let provider_model =
        resolve_image_model_for_resolution(&request.image_model, &request.resolution);
    let request_url =
        normalize_gemini_endpoint(&request.endpoint, &provider_model, &request.api_key);
    let product_images = resolve_request_images_with_debug(
        &request.product_images,
        &request.product_image_paths,
        &request.label_mode,
        "产品图",
        Some(job_control),
        request_id,
        "product",
    )?;
    let reference_images = resolve_request_images_with_debug(
        &request.reference_images,
        &request.reference_image_paths,
        &request.label_mode,
        "参考图",
        Some(job_control),
        request_id,
        "reference",
    )?;
    let mut parts = vec![json!({
      "text": format!(
        "{}\n\n请输出图片。目标比例：{}。目标清晰度：{}。",
        prompt,
        request.aspect_ratio,
        request.resolution
      )
    })];

    if !product_images.is_empty() {
        for image in product_images.iter().take(5) {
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
        for image in reference_images.iter().take(6) {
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

    let body = json!({
      "contents": [{"role":"user","parts": parts}],
      "generationConfig": {
        "responseModalities": ["TEXT", "IMAGE"],
        "imageConfig": {
          "imageSize": request.resolution,
          "aspectRatio": request.aspect_ratio
        }
      }
    });

    job_control.emit_api_debug(format!(
        "[{}] gemini-image-request endpoint={} model={} productImages={} referenceImages={} parts={} aspectRatio={} resolution={} promptChars={}",
        request_id,
        redact_url(&request_url),
        provider_model,
        product_images.len(),
        reference_images.len(),
        body["contents"][0]["parts"].as_array().map(|items| items.len()).unwrap_or(0),
        request.aspect_ratio,
        request.resolution,
        prompt.chars().count()
    ));

    let value = post_json_with_retry_attempts(
        client,
        job_control,
        &request_url,
        request_id,
        &body,
        None,
        IMAGE_CREATE_RETRY_ATTEMPTS,
    )
    .await?;
    extract_images_from_response(client, job_control, request_id, &value)
        .await
        .map(ImageProviderOutcome::Images)
}

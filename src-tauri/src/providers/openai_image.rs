use anyhow::Result;
use reqwest::Client;
use serde_json::{json, Value};

use crate::engine::JobControl;
use crate::job_types::ImageBatchRequest;

use super::http_retry::{
    post_image_json_with_retry_attempts, redact_url, IMAGE_CREATE_RETRY_ATTEMPTS,
};
use super::image_inputs::{extract_images_from_response, resolve_request_images_with_debug};
use super::image_task::{
    build_image_task_endpoint, get_generation_task_id, ImagePollingTask, ImageProviderOutcome,
};
use super::{normalize_endpoint, resolve_fixed_image_size, resolve_image_model_for_resolution};

pub(crate) async fn generate_openai_compatible_images(
    client: &Client,
    job_control: &JobControl,
    request_id: &str,
    request: &ImageBatchRequest,
    prompt: &str,
) -> Result<ImageProviderOutcome> {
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
    let mut content = Vec::<Value>::new();
    if !product_images.is_empty() {
        for image in product_images.iter().take(5) {
            content.push(json!({"type":"image_url","image_url":{"url": image}}));
        }
    }
    if !reference_images.is_empty() {
        for image in reference_images.iter().take(6) {
            content.push(json!({"type":"image_url","image_url":{"url": image}}));
        }
    }
    let provider_model =
        resolve_image_model_for_resolution(&request.image_model, &request.resolution);
    content.push(json!({"type":"text","text": prompt}));

    let body = json!({
      "model": &provider_model,
      "messages": [{"role":"user","content": content}],
      "max_tokens": 2000,
      "size": resolve_fixed_image_size(&request.aspect_ratio, &request.resolution)?,
      "imageSize": request.resolution,
      "aspect_ratio": request.aspect_ratio
    });

    let request_url = normalize_endpoint(&request.endpoint);
    job_control.emit_api_debug(format!(
        "[{}] openai-compatible-image-request endpoint={} model={} contentParts={} productImages={} referenceImages={} size={} aspectRatio={} resolution={} promptChars={}",
        request_id,
        redact_url(&request_url),
        provider_model,
        content.len(),
        product_images.len(),
        reference_images.len(),
        body["size"].as_str().unwrap_or(""),
        request.aspect_ratio,
        request.resolution,
        prompt.chars().count()
    ));
    let value = post_image_json_with_retry_attempts(
        client,
        job_control,
        &request_url,
        request_id,
        &body,
        Some(&request.api_key),
        IMAGE_CREATE_RETRY_ATTEMPTS,
    )
    .await?;
    match extract_images_from_response(client, job_control, request_id, &value).await {
        Ok(images) => Ok(ImageProviderOutcome::Images(images)),
        Err(image_error) => {
            if let Some(task_id) = get_generation_task_id(&value) {
                let endpoint = build_image_task_endpoint(&request_url, &task_id);
                return Ok(ImageProviderOutcome::Polling(ImagePollingTask {
                    endpoint: endpoint.clone(),
                    endpoints: vec![endpoint],
                    task_id,
                    api_key: request.api_key.clone(),
                    image_model: provider_model.clone(),
                }));
            }
            Err(image_error)
        }
    }
}

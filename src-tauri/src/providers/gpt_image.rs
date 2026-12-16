use anyhow::{anyhow, Result};
use reqwest::Client;
use serde_json::json;
use std::path::Path;

use crate::engine::JobControl;
use crate::job_types::ImageBatchRequest;

use super::http_retry::{
    post_image_json_with_retry_attempts, post_multipart_bytes_with_legacy_reqwest, redact_url,
    IMAGE_CREATE_RETRY_ATTEMPTS,
};
use super::image_inputs::{
    extract_images_from_response, prepare_model_input_for_submission,
    read_model_input_file_with_debug_async,
};
use super::image_task::{
    build_image_task_endpoint, get_generation_task_id, ImagePollingTask, ImageProviderOutcome,
};
use super::{
    build_gpt_image_urls, resolve_fixed_image_size, resolve_image_model_for_resolution,
    should_try_next_gpt_image_endpoint,
};

#[derive(Clone)]
struct GptImageInput {
    bytes: Vec<u8>,
    file_name: String,
    mime_type: String,
    source_bytes: usize,
    optimized: bool,
    detail: String,
}

struct GptMultipartInputPlan {
    images: Vec<GptImageInput>,
    original_count: usize,
    index_count: usize,
    trimmed_count: usize,
    detail: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum GptMultipartImageField {
    StandardArray,
    RepeatedImage,
}

impl GptMultipartImageField {
    fn field_name(self) -> &'static str {
        match self {
            GptMultipartImageField::StandardArray => "image[]",
            GptMultipartImageField::RepeatedImage => "image",
        }
    }

    fn label(self) -> &'static str {
        match self {
            GptMultipartImageField::StandardArray => "image[]",
            GptMultipartImageField::RepeatedImage => "image",
        }
    }
}

const GPT_MAX_PRODUCT_IMAGES: usize = 5;
const GPT_MAX_REFERENCE_IMAGES: usize = 5;
const GPT_MAX_INDEX_IMAGES: usize = 1;
const GPT_MULTIPART_SUBMIT_ATTEMPTS: usize = 2;

fn is_reference_index_image(input: &GptImageInput) -> bool {
    let normalized = input.file_name.to_ascii_lowercase();
    normalized.contains("image-index") || normalized.contains("index-grid")
}

fn prepare_gpt_multipart_inputs(
    product_images: &[GptImageInput],
    reference_images: &[GptImageInput],
) -> GptMultipartInputPlan {
    let original_count = product_images.len() + reference_images.len();
    let mut images: Vec<GptImageInput> = product_images
        .iter()
        .take(GPT_MAX_PRODUCT_IMAGES)
        .cloned()
        .collect();
    let product_trimmed = product_images.len().saturating_sub(images.len());
    let index_total = reference_images
        .iter()
        .filter(|image| is_reference_index_image(image))
        .count();
    let selected_index_images: Vec<GptImageInput> = reference_images
        .iter()
        .filter(|image| is_reference_index_image(image))
        .take(GPT_MAX_INDEX_IMAGES)
        .cloned()
        .collect();
    let non_index_references: Vec<GptImageInput> = reference_images
        .iter()
        .filter(|image| !is_reference_index_image(image))
        .take(GPT_MAX_REFERENCE_IMAGES)
        .cloned()
        .collect();
    let reference_trimmed = reference_images
        .len()
        .saturating_sub(index_total)
        .saturating_sub(non_index_references.len());
    let index_trimmed = index_total.saturating_sub(selected_index_images.len());
    images.extend(non_index_references);
    images.extend(selected_index_images);

    if images.is_empty() {
        if let Some(fallback_reference) = reference_images.first() {
            images.push(fallback_reference.clone());
        }
    }

    let index_count = index_total.min(GPT_MAX_INDEX_IMAGES);
    let trimmed_count = product_trimmed + reference_trimmed + index_trimmed;
    let detail = format!(
        "productKept={}/{} referenceKept={}/{} indexKept={}/{} trimmed={} policy=maxProduct{}+maxReference{}+maxIndex{}",
        product_images.len().min(GPT_MAX_PRODUCT_IMAGES),
        product_images.len(),
        reference_images
            .len()
            .saturating_sub(index_total)
            .min(GPT_MAX_REFERENCE_IMAGES),
        reference_images.len().saturating_sub(index_total),
        index_count,
        index_total,
        trimmed_count,
        GPT_MAX_PRODUCT_IMAGES,
        GPT_MAX_REFERENCE_IMAGES,
        GPT_MAX_INDEX_IMAGES
    );

    GptMultipartInputPlan {
        images,
        original_count,
        index_count,
        trimmed_count,
        detail,
    }
}

fn gpt_multipart_image_field_for_endpoint(endpoint: &str) -> GptMultipartImageField {
    let normalized = endpoint.to_ascii_lowercase();
    if normalized.contains("chaojizhiti.com") || normalized.contains("guangheapi") {
        GptMultipartImageField::RepeatedImage
    } else {
        GptMultipartImageField::StandardArray
    }
}

fn multipart_escape(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\r', " ")
        .replace('\n', " ")
}

fn push_multipart_field(chunks: &mut Vec<u8>, boundary: &str, name: &str, value: &str) {
    chunks.extend_from_slice(format!("--{}\r\n", boundary).as_bytes());
    chunks.extend_from_slice(
        format!(
            "Content-Disposition: form-data; name=\"{}\"\r\n\r\n",
            multipart_escape(name)
        )
        .as_bytes(),
    );
    chunks.extend_from_slice(value.as_bytes());
    chunks.extend_from_slice(b"\r\n");
}

fn push_multipart_file(
    chunks: &mut Vec<u8>,
    boundary: &str,
    name: &str,
    file_name: &str,
    mime_type: &str,
    data: &[u8],
) {
    chunks.extend_from_slice(format!("--{}\r\n", boundary).as_bytes());
    chunks.extend_from_slice(
        format!(
            "Content-Disposition: form-data; name=\"{}\"; filename=\"{}\"\r\n",
            multipart_escape(name),
            multipart_escape(file_name)
        )
        .as_bytes(),
    );
    chunks.extend_from_slice(format!("Content-Type: {}\r\n\r\n", mime_type).as_bytes());
    chunks.extend_from_slice(data);
    chunks.extend_from_slice(b"\r\n");
}

fn build_gpt_multipart_body(
    images: &[GptImageInput],
    image_field: GptMultipartImageField,
    model: &str,
    prompt: &str,
    size: &str,
    quality: &str,
    output_format: &str,
    output_count: usize,
) -> (Vec<u8>, String) {
    let boundary = format!("----guang-gpt-image-{}", uuid::Uuid::new_v4().simple());
    let mut chunks = Vec::new();
    push_multipart_field(&mut chunks, &boundary, "model", model);
    push_multipart_field(&mut chunks, &boundary, "prompt", prompt);
    push_multipart_field(&mut chunks, &boundary, "size", size);
    push_multipart_field(&mut chunks, &boundary, "quality", quality);
    push_multipart_field(&mut chunks, &boundary, "output_format", output_format);
    push_multipart_field(&mut chunks, &boundary, "n", &output_count.to_string());
    for image in images {
        push_multipart_file(
            &mut chunks,
            &boundary,
            image_field.field_name(),
            &image.file_name,
            &image.mime_type,
            &image.bytes,
        );
    }
    chunks.extend_from_slice(format!("--{}--\r\n", boundary).as_bytes());
    (
        chunks,
        format!("multipart/form-data; boundary={}", boundary),
    )
}

fn extension_from_mime(mime_type: &str) -> &'static str {
    if mime_type.contains("jpeg") || mime_type.contains("jpg") {
        "jpg"
    } else if mime_type.contains("webp") {
        "webp"
    } else if mime_type.contains("gif") {
        "gif"
    } else {
        "png"
    }
}

fn file_name_from_path(file_path: &str, fallback_index: usize, mime_type: &str) -> String {
    Path::new(file_path)
        .file_name()
        .and_then(|value| value.to_str())
        .filter(|value| !value.trim().is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| {
            format!(
                "input_{}.{}",
                fallback_index + 1,
                extension_from_mime(mime_type)
            )
        })
}

fn file_name_with_extension(file_name: &str, extension: &str) -> String {
    let stem = Path::new(file_name)
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.trim().is_empty())
        .unwrap_or("input");
    format!("{}.{}", stem, extension.trim_start_matches('.'))
}

fn build_gpt_image_input_from_bytes(
    bytes: Vec<u8>,
    file_name: String,
    mime_type: String,
) -> Result<GptImageInput> {
    if bytes.is_empty() {
        return Err(anyhow!("image bytes are empty: {}", file_name));
    }

    let source_bytes = bytes.len();
    let prepared = prepare_model_input_for_submission(bytes, &mime_type)?;

    Ok(GptImageInput {
        bytes: prepared.bytes,
        file_name: if prepared.optimized {
            file_name_with_extension(&file_name, "jpg")
        } else {
            file_name
        },
        mime_type: prepared.mime_type,
        source_bytes,
        optimized: prepared.optimized,
        detail: prepared.detail,
    })
}

async fn build_gpt_image_inputs(
    inline_images: &[String],
    file_paths: &[String],
    job_control: Option<&JobControl>,
    request_id: &str,
    group: &str,
) -> Result<Vec<GptImageInput>> {
    let mut inputs = Vec::with_capacity(file_paths.len() + inline_images.len());
    if !file_paths.is_empty() {
        for (index, file_path) in file_paths.iter().enumerate() {
            let (bytes, mime_type, source_label) =
                read_model_input_file_with_debug_async(file_path, job_control, request_id).await?;
            inputs.push(build_gpt_image_input_from_bytes(
                bytes,
                file_name_from_path(&source_label, index, &mime_type),
                mime_type,
            )?);
        }
    }

    let inline_offset = inputs.len();
    let inline_images_are_memory_index = group == "reference" && !file_paths.is_empty();
    inputs.extend(
        inline_images
            .iter()
            .filter(|value| !value.trim().is_empty())
            .enumerate()
            .map(|(index, image)| {
                let normalized = crate::image_parser::normalize_image_data(image, None)?;
                let file_name = if inline_images_are_memory_index {
                    format!("image-index-inline_{}.{}", index + 1, normalized.extension)
                } else {
                    format!(
                        "input_{}.{}",
                        inline_offset + index + 1,
                        normalized.extension
                    )
                };
                build_gpt_image_input_from_bytes(normalized.bytes, file_name, normalized.mime_type)
            })
            .collect::<Result<Vec<_>>>()?,
    );

    Ok(inputs)
}

fn build_gpt_generation_task_endpoint(endpoint: &str, task_id: &str) -> String {
    let generation_endpoint = build_gpt_image_urls(endpoint, "generations")
        .into_iter()
        .next()
        .unwrap_or_else(|| endpoint.trim().trim_end_matches('/').to_string());
    build_image_task_endpoint(&generation_endpoint, task_id)
}

fn build_gpt_task_poll_endpoints(
    source_url: &str,
    configured_endpoint: &str,
    task_id: &str,
) -> Vec<String> {
    let mut endpoints = Vec::<String>::new();
    for endpoint in std::iter::once(source_url.trim().trim_end_matches('/').to_string())
        .chain(build_gpt_image_urls(configured_endpoint, "generations"))
        .chain(build_gpt_image_urls(configured_endpoint, "edits"))
    {
        let task_endpoint = build_image_task_endpoint(&endpoint, task_id);
        if !endpoints.iter().any(|existing| existing == &task_endpoint) {
            endpoints.push(task_endpoint);
        }
    }
    endpoints
}

fn should_use_gpt_image_2_doc_fields(image_model: &str) -> bool {
    let _ = image_model;
    // Keep GPT Image 2 requests aligned with the known-good reference apps:
    // model/prompt/size/quality/output_format/n plus repeated image fields.
    false
}

pub(crate) async fn generate_gpt_images(
    client: &Client,
    job_control: &JobControl,
    request_id: &str,
    request: &ImageBatchRequest,
    prompt: &str,
) -> Result<ImageProviderOutcome> {
    let product_images = build_gpt_image_inputs(
        &request.product_images,
        &request.product_image_paths,
        Some(job_control),
        request_id,
        "product",
    )
    .await?;
    let reference_images = build_gpt_image_inputs(
        &request.reference_images,
        &request.reference_image_paths,
        Some(job_control),
        request_id,
        "reference",
    )
    .await?;
    let has_input_images = !product_images.is_empty() || !reference_images.is_empty();
    let path = if has_input_images {
        "edits"
    } else {
        "generations"
    };
    let provider_model =
        resolve_image_model_for_resolution(&request.image_model, &request.resolution);
    let urls = build_gpt_image_urls(&request.endpoint, path);
    let resolved_size =
        resolve_fixed_image_size(&request.aspect_ratio, &request.resolution)?.to_string();
    let final_prompt = prompt.to_string();
    let output_count = request.output_count.unwrap_or(1).max(1);
    let use_gpt_image_2_doc_fields = should_use_gpt_image_2_doc_fields(&request.image_model);

    let mut last_error = String::new();
    for (url_index, url) in urls.iter().enumerate() {
        job_control.emit_api_debug(format!(
            "[{}] gpt-image-candidate urlIndex={}/{} endpoint={} apiPath={} model={} hasInputImages={} productImages={} referenceImages={} size={} quality={} outputFormat={} outputCompression={} background={} moderation={} n={} promptChars={}",
            request_id,
            url_index + 1,
            urls.len(),
            redact_url(url),
            path,
            provider_model,
            has_input_images,
            product_images.len(),
            reference_images.len(),
            resolved_size,
            request.image_quality,
            request.image_output_format,
            if use_gpt_image_2_doc_fields { "80" } else { "default" },
            if use_gpt_image_2_doc_fields { "auto" } else { "default" },
            if use_gpt_image_2_doc_fields { "auto" } else { "default" },
            output_count,
            final_prompt.chars().count()
        ));
        let result = if has_input_images {
            let input_plan = prepare_gpt_multipart_inputs(&product_images, &reference_images);
            let images = input_plan.images;
            let image_field = gpt_multipart_image_field_for_endpoint(url);
            let source_upload_bytes: usize = images.iter().map(|image| image.source_bytes).sum();
            let upload_bytes: usize = images.iter().map(|image| image.bytes.len()).sum();
            let optimized_count = images.iter().filter(|image| image.optimized).count();
            for (input_index, image) in images.iter().enumerate() {
                job_control.emit_api_debug(format!(
                    "[{}] model-input-prepared group=gpt-multipart index={} source={} sourceBytes={} uploadBytes={} optimized={} mimeType={} detail={}",
                    request_id,
                    input_index + 1,
                    image.file_name,
                    image.source_bytes,
                    image.bytes.len(),
                    image.optimized,
                    image.mime_type,
                    image.detail
                ));
            }
            job_control.emit_api_debug(format!(
                "[{}] gpt-image-multipart-inputs files={} sourceFiles={} sourceUploadBytes={} uploadBytes={} optimizedInputs={} field={} directFilePaths={} indexImages={} trimmedInputs={} plan={} fields=stable",
                request_id,
                images.len(),
                input_plan.original_count,
                source_upload_bytes,
                upload_bytes,
                optimized_count,
                image_field.label(),
                !request.product_image_paths.is_empty() || !request.reference_image_paths.is_empty(),
                input_plan.index_count,
                input_plan.trimmed_count,
                input_plan.detail
            ));
            let (body, content_type) = build_gpt_multipart_body(
                &images,
                image_field,
                &provider_model,
                &final_prompt,
                &resolved_size,
                &request.image_quality,
                &request.image_output_format,
                output_count,
            );
            job_control.emit_api_debug(format!(
                "[{}] gpt-image-manual-multipart bodyBytes={} contentType=multipart/form-data",
                request_id,
                body.len()
            ));
            post_multipart_bytes_with_legacy_reqwest(
                job_control,
                url,
                request_id,
                body,
                content_type,
                &request.api_key,
                GPT_MULTIPART_SUBMIT_ATTEMPTS,
            )
            .await
        } else {
            let mut body = json!({
              "model": &provider_model,
              "prompt": final_prompt,
              "size": resolved_size,
              "quality": request.image_quality,
              "output_format": request.image_output_format,
              "n": output_count
            });
            if use_gpt_image_2_doc_fields {
                if let Some(map) = body.as_object_mut() {
                    map.insert("output_compression".to_string(), json!(80));
                    map.insert("background".to_string(), json!("auto"));
                    map.insert("moderation".to_string(), json!("auto"));
                }
            }
            post_image_json_with_retry_attempts(
                client,
                job_control,
                url,
                request_id,
                &body,
                Some(&request.api_key),
                IMAGE_CREATE_RETRY_ATTEMPTS,
            )
            .await
        };

        match result {
            Ok(value) => {
                match extract_images_from_response(client, job_control, request_id, &value).await {
                    Ok(images) => return Ok(ImageProviderOutcome::Images(images)),
                    Err(image_error) => {
                        if let Some(task_id) = get_generation_task_id(&value) {
                            let endpoints =
                                build_gpt_task_poll_endpoints(url, &request.endpoint, &task_id);
                            let endpoint = endpoints.first().cloned().unwrap_or_else(|| {
                                build_gpt_generation_task_endpoint(&request.endpoint, &task_id)
                            });
                            log::info!(
                                "[{}] gpt image task accepted taskId={} endpoint={} fallbackEndpoints={} sourceEndpoint={}",
                                request_id,
                                task_id,
                                endpoint,
                                endpoints.len(),
                                url
                            );
                            return Ok(ImageProviderOutcome::Polling(ImagePollingTask {
                                task_id,
                                endpoint,
                                endpoints,
                                api_key: request.api_key.clone(),
                                image_model: provider_model.clone(),
                            }));
                        }
                        job_control.emit_api_debug(format!(
                            "[{}] gpt-image-no-task-id-no-image action=cannot-poll error={}",
                            request_id, image_error
                        ));
                        return Err(image_error);
                    }
                }
            }
            Err(err) => {
                let message = err.to_string();
                if message.trim_start().starts_with("<!doctype")
                    || message.trim_start().starts_with("<html")
                {
                    log::warn!(
                        "[{}] gpt image candidate returned html: {}",
                        request_id,
                        url
                    );
                }
                let has_next_candidate = url_index + 1 < urls.len();
                if !has_next_candidate || !should_try_next_gpt_image_endpoint(&message) {
                    return Err(anyhow!(message));
                }
                log::warn!(
          "[{}] gpt image endpoint candidate failed before model creation, trying next endpoint: {}",
          request_id,
          url
        );
                last_error = message;
            }
        }
    }

    Err(anyhow!(last_error))
}

#[cfg(test)]
mod tests {
    use super::{
        build_gpt_generation_task_endpoint, build_gpt_image_input_from_bytes,
        build_gpt_image_inputs, build_gpt_task_poll_endpoints,
        gpt_multipart_image_field_for_endpoint, prepare_gpt_multipart_inputs,
        should_use_gpt_image_2_doc_fields, GptMultipartImageField,
    };
    use image::{codecs::png::PngEncoder, ColorType, ImageBuffer, ImageEncoder, Rgba};
    use std::{fs, path::PathBuf, process, time::SystemTime};

    #[test]
    fn gpt_image_task_polling_uses_generation_endpoint() {
        assert_eq!(
            build_gpt_generation_task_endpoint("https://api.example.com", "task 1"),
            "https://api.example.com/v1/images/generations/task%201"
        );
        assert_eq!(
            build_gpt_generation_task_endpoint("https://demo.chaojizhiti.com", "abc"),
            "https://demo.chaojizhiti.com/v1/images/generations/abc"
        );
    }

    #[test]
    fn gpt_image_2_uses_reference_minimal_fields() {
        assert!(!should_use_gpt_image_2_doc_fields("gpt-image-2"));
        assert!(!should_use_gpt_image_2_doc_fields("GPT-IMAGE-2"));
        assert!(!should_use_gpt_image_2_doc_fields("gpt-image-1"));
    }

    #[test]
    fn gpt_multipart_input_is_downscaled_for_large_images() {
        let image = ImageBuffer::from_fn(2600, 1800, |x, y| {
            Rgba([
                ((x * 37 + y * 13) % 256) as u8,
                ((x * 11 + y * 29) % 256) as u8,
                ((x * 7 + y * 53) % 256) as u8,
                255,
            ])
        });
        let mut bytes = Vec::new();
        PngEncoder::new(&mut bytes)
            .write_image(&image, 2600, 1800, ColorType::Rgba8.into())
            .expect("encode png");

        let input = build_gpt_image_input_from_bytes(
            bytes.clone(),
            "large.png".to_string(),
            "image/png".to_string(),
        )
        .expect("optimized input");

        assert!(input.optimized);
        assert_eq!(input.mime_type, "image/jpeg");
        assert!(input.bytes.len() < bytes.len());
        assert_eq!(input.source_bytes, bytes.len());
    }

    #[test]
    fn gpt_multipart_file_paths_keep_original_bytes_without_label_bar() {
        let image = ImageBuffer::from_pixel(32, 32, Rgba([12, 34, 56, 255]));
        let mut bytes = Vec::new();
        PngEncoder::new(&mut bytes)
            .write_image(&image, 32, 32, ColorType::Rgba8.into())
            .expect("encode png");

        let unique = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let path: PathBuf =
            std::env::temp_dir().join(format!("guang-gpt-input-{}-{}.png", process::id(), unique));
        fs::write(&path, &bytes).expect("write temp image");

        let path_text = path.to_string_lossy().to_string();
        let inputs = tauri::async_runtime::block_on(build_gpt_image_inputs(
            &[],
            &[path_text],
            None,
            "",
            "product",
        ))
        .expect("load gpt inputs");
        let _ = fs::remove_file(&path);

        assert_eq!(inputs.len(), 1);
        assert_eq!(inputs[0].bytes, bytes);
        assert_eq!(inputs[0].source_bytes, bytes.len());
        assert_eq!(inputs[0].mime_type, "image/png");
        assert!(!inputs[0].optimized);
    }

    #[test]
    fn gpt_multipart_inputs_merge_paths_and_inline_index_images() {
        use base64::Engine;

        let image = ImageBuffer::from_pixel(32, 32, Rgba([12, 34, 56, 255]));
        let mut bytes = Vec::new();
        PngEncoder::new(&mut bytes)
            .write_image(&image, 32, 32, ColorType::Rgba8.into())
            .expect("encode png");

        let unique = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let path: PathBuf = std::env::temp_dir().join(format!(
            "guang-gpt-mixed-input-{}-{}.png",
            process::id(),
            unique
        ));
        fs::write(&path, &bytes).expect("write temp image");

        let inline_data_url = format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(&bytes)
        );
        let path_text = path.to_string_lossy().to_string();
        let inputs = tauri::async_runtime::block_on(build_gpt_image_inputs(
            &[inline_data_url],
            &[path_text],
            None,
            "",
            "reference",
        ))
        .expect("load mixed gpt inputs");
        let _ = fs::remove_file(&path);

        assert_eq!(inputs.len(), 2);
        assert!(!inputs[0].file_name.contains("image-index"));
        assert!(inputs[1].file_name.contains("image-index-inline"));
        assert_eq!(inputs[0].bytes, bytes);
        assert_eq!(inputs[1].bytes, bytes);
    }

    #[test]
    fn gpt_multipart_field_strategy_is_endpoint_aware() {
        assert_eq!(
            gpt_multipart_image_field_for_endpoint("https://api.openai.com/v1/images/edits"),
            GptMultipartImageField::StandardArray
        );
        assert_eq!(
            gpt_multipart_image_field_for_endpoint(
                "https://guangheapi.chaojizhiti.com/v1/images/edits"
            ),
            GptMultipartImageField::RepeatedImage
        );
    }

    #[test]
    fn gpt_multipart_inputs_keep_one_index_image_and_prioritize_products() {
        fn make_input(name: &str) -> super::GptImageInput {
            super::GptImageInput {
                bytes: vec![1, 2, 3],
                file_name: name.to_string(),
                mime_type: "image/png".to_string(),
                source_bytes: 3,
                optimized: false,
                detail: "test".to_string(),
            }
        }

        let products = vec![
            make_input("product-1.png"),
            make_input("product-2.png"),
            make_input("product-3.png"),
            make_input("product-4.png"),
            make_input("product-5.png"),
            make_input("product-6.png"),
        ];
        let references = vec![
            make_input("image-index-grid.png"),
            make_input("reference-1.png"),
            make_input("reference-2.png"),
            make_input("reference-3.png"),
            make_input("reference-4.png"),
            make_input("reference-5.png"),
            make_input("reference-6.png"),
        ];

        let plan = prepare_gpt_multipart_inputs(&products, &references);

        assert_eq!(plan.images.len(), 11);
        assert_eq!(plan.original_count, 13);
        assert_eq!(plan.index_count, 1);
        assert_eq!(plan.trimmed_count, 2);
        assert_eq!(plan.images[0].file_name, "product-1.png");
        assert_eq!(plan.images[4].file_name, "product-5.png");
        assert!(plan
            .images
            .iter()
            .all(|image| image.file_name != "product-6.png"));
        assert!(plan
            .images
            .iter()
            .any(|image| image.file_name == "reference-5.png"));
        assert!(plan
            .images
            .iter()
            .all(|image| image.file_name != "reference-6.png"));
        assert_eq!(
            plan.images
                .iter()
                .filter(|image| image.file_name.contains("index"))
                .count(),
            1
        );
    }

    #[test]
    fn gpt_task_poll_endpoints_include_submit_generations_and_edits() {
        let endpoints = build_gpt_task_poll_endpoints(
            "https://api.example.com/v1/images/edits",
            "https://api.example.com",
            "task 1",
        );

        assert_eq!(
            endpoints.first().map(String::as_str),
            Some("https://api.example.com/v1/images/edits/task%201")
        );
        assert!(endpoints
            .iter()
            .any(|endpoint| endpoint == "https://api.example.com/v1/images/generations/task%201"));
        assert!(endpoints
            .iter()
            .any(|endpoint| endpoint == "https://api.example.com/v1/images/edits/task%201"));
        let unique_count = endpoints
            .iter()
            .collect::<std::collections::HashSet<_>>()
            .len();
        assert_eq!(endpoints.len(), unique_count);
    }
}

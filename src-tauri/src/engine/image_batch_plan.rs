use std::path::{Path, PathBuf};

use crate::job_types::ImageBatchRequest;

pub(crate) const WAITING_TIMEOUT_RETRY_ATTEMPTS: usize = 1;

#[derive(Clone)]
pub(crate) struct ImageWorkItem {
    pub item_id: String,
    pub style_name: Option<String>,
    pub prompt: String,
    pub product_images: Vec<String>,
    pub reference_images: Vec<String>,
    pub product_image_paths: Vec<String>,
    pub reference_image_paths: Vec<String>,
    pub output_dir: PathBuf,
}

pub(crate) fn sanitize_filename(name: &str) -> String {
    name.chars()
        .map(|ch| match ch {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            _ => ch,
        })
        .collect()
}

pub(crate) fn is_retryable_image_outer_error(error: &str) -> bool {
    let lower = error.to_ascii_lowercase();
    if lower.contains("multipart request failed:") {
        return false;
    }
    if lower.contains("request failed:") {
        return true;
    }
    if lower.contains("polling task failed:") || lower.contains("polling task transient failed:") {
        return true;
    }

    [408, 429, 500, 502, 503, 504, 520, 521, 522, 524]
        .iter()
        .any(|status| {
            lower.contains(&format!("-> {}:", status))
                || lower.contains(&format!("status={}", status))
                || lower.contains(&format!("status {}", status))
                || lower.contains(&format!("status_code={}", status))
                || lower.contains(&format!("status code {}", status))
                || lower.contains(&format!("http {}", status))
                || lower.contains(&format!("\"status\":{}", status))
                || lower.contains(&format!("\"status\": {}", status))
                || lower.contains(&format!("'status':{}", status))
                || lower.contains(&format!("'status': {}", status))
        })
}

pub(crate) fn is_waiting_timeout_error(error: &str) -> bool {
    error.to_ascii_lowercase().contains("waiting timeout")
}

pub(crate) fn should_retry_waiting_timeout(error: &str, used_retries: usize) -> bool {
    is_waiting_timeout_error(error) && used_retries < WAITING_TIMEOUT_RETRY_ATTEMPTS
}

pub(crate) fn classify_failure_type(error: &str) -> &'static str {
    let lower = error.to_lowercase();
    if lower.contains("request canceled") {
        "canceled"
    } else if lower.contains("error sending request")
        || lower.contains("connection closed")
        || lower.contains("connection reset")
        || lower.contains("network")
    {
        "network"
    } else if lower.contains("waiting timeout")
        || lower.contains("request timed out")
        || lower.contains("timed out")
        || lower.contains("请求超时")
    {
        "timeout"
    } else if lower.contains("safety")
        || lower.contains("content_filter")
        || lower.contains("prohibited")
        || lower.contains("violated")
        || lower.contains("违规")
        || lower.contains("审核")
    {
        "safety"
    } else if lower.contains("fewer images")
        || lower.contains("no valid images")
        || lower.contains("未包含图片")
        || lower.contains("empty")
    {
        "empty_image"
    } else if lower.contains("save image") || lower.contains("write") || lower.contains("rename") {
        "save_failed"
    } else if lower.contains("429") {
        "rate_limit"
    } else if lower.contains("408")
        || lower.contains("500")
        || lower.contains("502")
        || lower.contains("503")
        || lower.contains("504")
    {
        "network"
    } else {
        "error"
    }
}

#[cfg(test)]
mod tests {
    use super::classify_failure_type;

    #[test]
    fn failure_type_ignores_reqwest_boolean_timeout_diagnostic() {
        let error = "multipart request failed: error sending request | reqwest={timeout:false, connect:false, request:true} | source2=connection closed before message completed";
        assert_eq!(classify_failure_type(error), "network");
    }
}

pub(crate) fn expected_output_count_for_request(request: &ImageBatchRequest) -> usize {
    if request.generation_mode == "inline" {
        request.output_count.unwrap_or(1).max(1)
    } else {
        1
    }
}

pub(crate) fn build_image_work_items(
    request: &ImageBatchRequest,
    root_output_dir: &Path,
) -> Vec<ImageWorkItem> {
    if let Some(style_tasks) = request
        .style_tasks
        .as_ref()
        .filter(|items| !items.is_empty())
    {
        let mut work_items = Vec::new();
        let mut sequence = 1usize;
        for style_task in style_tasks {
            let style_name = style_task.style_name.trim();
            let style_dir_name = if style_name.is_empty() {
                "未命名款式"
            } else {
                style_name
            };
            let output_dir = root_output_dir.join(sanitize_filename(style_dir_name));
            for prompt in &style_task.prompts {
                work_items.push(ImageWorkItem {
                    item_id: format!("{:06}", sequence),
                    style_name: Some(style_dir_name.to_string()),
                    prompt: prompt.clone(),
                    product_images: style_task.product_images.clone().unwrap_or_default(),
                    reference_images: style_task.reference_images.clone().unwrap_or_default(),
                    product_image_paths: style_task.product_image_paths.clone(),
                    reference_image_paths: style_task.reference_image_paths.clone(),
                    output_dir: output_dir.clone(),
                });
                sequence += 1;
            }
        }
        return work_items;
    }

    request
        .prompts
        .iter()
        .enumerate()
        .map(|(index, prompt)| ImageWorkItem {
            item_id: format!("{:06}", index + 1),
            style_name: None,
            prompt: prompt.clone(),
            product_images: request.product_images.clone(),
            reference_images: request.reference_images.clone(),
            product_image_paths: request.product_image_paths.clone(),
            reference_image_paths: request.reference_image_paths.clone(),
            output_dir: root_output_dir.to_path_buf(),
        })
        .collect()
}

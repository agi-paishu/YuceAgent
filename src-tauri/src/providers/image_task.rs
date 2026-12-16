use anyhow::{anyhow, Result};
use reqwest::Client;
use serde_json::Value;
use std::time::Duration;

use crate::engine::JobControl;
use crate::job_types::NormalizedImage;

use super::http_retry::{
    compact_response_preview, ensure_not_canceled, run_with_cancel, IMAGE_POLL_REQUEST_TIMEOUT_SECS,
};
use super::image_inputs::extract_images_from_response;

#[derive(Clone, Debug)]
pub(crate) struct ImagePollingTask {
    pub task_id: String,
    pub endpoint: String,
    pub endpoints: Vec<String>,
    pub api_key: String,
    pub image_model: String,
}

#[derive(Debug)]
pub(crate) enum ImageProviderOutcome {
    Images(Vec<NormalizedImage>),
    Polling(ImagePollingTask),
}

fn nested_string_field<'a>(value: &'a Value, path: &[&str]) -> Option<&'a str> {
    let mut cursor = value;
    for key in path {
        cursor = cursor.get(*key)?;
    }
    cursor.as_str()
}

pub(crate) fn get_generation_task_id(payload: &Value) -> Option<String> {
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
    .find_map(|path| nested_string_field(payload, path))
    .map(str::trim)
    .filter(|value| !value.is_empty())
    .map(ToString::to_string)
}

pub(crate) fn get_generation_task_status(payload: &Value) -> String {
    [
        &["status"][..],
        &["state"][..],
        &["task_status"][..],
        &["taskStatus"][..],
        &["data", "status"][..],
        &["data", "state"][..],
        &["data", "task_status"][..],
        &["data", "taskStatus"][..],
        &["result", "status"][..],
        &["result", "state"][..],
        &["result", "task_status"][..],
        &["result", "taskStatus"][..],
        &["task", "status"][..],
        &["task", "state"][..],
    ]
    .iter()
    .find_map(|path| nested_string_field(payload, path))
    .unwrap_or("")
    .trim()
    .to_ascii_lowercase()
}

pub(crate) fn build_image_task_endpoint(endpoint: &str, task_id: &str) -> String {
    format!(
        "{}/{}",
        endpoint.trim().trim_end_matches('/'),
        urlencoding::encode(task_id)
    )
}

fn is_terminal_failure_status(status: &str) -> bool {
    matches!(
        status,
        "failed" | "failure" | "error" | "cancelled" | "canceled"
    )
}

fn is_retryable_poll_status(status: u16) -> bool {
    matches!(
        status,
        408 | 429 | 500 | 502 | 503 | 504 | 520 | 521 | 522 | 524
    )
}

async fn poll_image_task_endpoint_once(
    client: &Client,
    job_control: &JobControl,
    request_id: &str,
    task: &ImagePollingTask,
    endpoint: &str,
) -> Result<Option<Vec<NormalizedImage>>> {
    ensure_not_canceled(job_control)?;
    let request = client
        .get(endpoint)
        .bearer_auth(&task.api_key)
        .timeout(Duration::from_secs(IMAGE_POLL_REQUEST_TIMEOUT_SECS));
    let response = run_with_cancel(job_control, request.send()).await;
    let response = match response {
        Ok(response) => response,
        Err(err) => {
            log::warn!(
                "[{}] image task poll request error taskId={} endpoint={} error={}",
                request_id,
                task.task_id,
                endpoint,
                err
            );
            return Err(anyhow!(
                "polling task transient failed: task_id={} model={} request failed: {}",
                task.task_id,
                task.image_model,
                err
            ));
        }
    };

    let status = response.status().as_u16();
    let text = response.text().await.unwrap_or_default();
    if !(200..300).contains(&status) {
        if is_retryable_poll_status(status) {
            log::warn!(
                "[{}] image task poll transient status taskId={} status={} body={}",
                request_id,
                task.task_id,
                status,
                compact_response_preview(&text, 500)
            );
            return Err(anyhow!(
                "polling task transient failed: task_id={} model={} status={} body={}",
                task.task_id,
                task.image_model,
                status,
                compact_response_preview(&text, 1000)
            ));
        }
        return Err(anyhow!(
            "polling task non_retryable_failed: task_id={} model={} status={} body={}",
            task.task_id,
            task.image_model,
            status,
            compact_response_preview(&text, 2000)
        ));
    }

    let value = match serde_json::from_str::<Value>(&text) {
        Ok(value) => value,
        Err(err) => {
            log::warn!(
                "[{}] image task poll returned invalid JSON taskId={} error={} body={}",
                request_id,
                task.task_id,
                err,
                compact_response_preview(&text, 500)
            );
            return Err(anyhow!(
                "polling task transient failed: task_id={} model={} invalid JSON: {}",
                task.task_id,
                task.image_model,
                err
            ));
        }
    };

    if let Ok(images) = extract_images_from_response(client, job_control, request_id, &value).await
    {
        return Ok(Some(images));
    }

    let status = get_generation_task_status(&value);
    if is_terminal_failure_status(&status) {
        let message = value
            .get("error")
            .and_then(|error| error.get("message"))
            .and_then(|message| message.as_str())
            .or_else(|| value.get("message").and_then(|message| message.as_str()))
            .unwrap_or("image task failed");
        return Err(anyhow!(
            "polling task failed: task_id={} model={} task_status={} message={}",
            task.task_id,
            task.image_model,
            status,
            compact_response_preview(message, 1000)
        ));
    }

    Ok(None)
}

pub(crate) async fn poll_image_task_once(
    client: &Client,
    job_control: &JobControl,
    request_id: &str,
    task: &ImagePollingTask,
) -> Result<Option<Vec<NormalizedImage>>> {
    let endpoints = if task.endpoints.is_empty() {
        vec![task.endpoint.clone()]
    } else {
        task.endpoints.clone()
    };
    let mut last_error: Option<anyhow::Error> = None;

    for (index, endpoint) in endpoints.iter().enumerate() {
        match poll_image_task_endpoint_once(client, job_control, request_id, task, endpoint).await {
            Ok(result) => return Ok(result),
            Err(err) => {
                let message = err.to_string();
                if index + 1 < endpoints.len() {
                    log::warn!(
                        "[{}] image task poll endpoint failed taskId={} endpointIndex={}/{} endpoint={} action=try-next error={}",
                        request_id,
                        task.task_id,
                        index + 1,
                        endpoints.len(),
                        endpoint,
                        compact_response_preview(&message, 1000)
                    );
                    last_error = Some(err);
                    continue;
                }
                return Err(err);
            }
        }
    }

    Err(last_error
        .unwrap_or_else(|| anyhow!("polling task has no endpoint: task_id={}", task.task_id)))
}

#[cfg(test)]
mod tests {
    use super::{build_image_task_endpoint, get_generation_task_id, get_generation_task_status};
    use serde_json::json;

    #[test]
    fn detects_generation_task_id_from_common_shapes() {
        assert_eq!(
            get_generation_task_id(&json!({"task_id": "task_1"})).as_deref(),
            Some("task_1")
        );
        assert_eq!(
            get_generation_task_id(&json!({"data": {"generationId": "gen_2"}})).as_deref(),
            Some("gen_2")
        );
        assert_eq!(
            get_generation_task_id(&json!({"task": {"taskId": "task_3"}})).as_deref(),
            Some("task_3")
        );
    }

    #[test]
    fn detects_generation_task_status_from_common_shapes() {
        assert_eq!(
            get_generation_task_status(&json!({"result": {"taskStatus": "PROCESSING"}})),
            "processing"
        );
        assert_eq!(
            get_generation_task_status(&json!({"data": {"state": "failed"}})),
            "failed"
        );
    }

    #[test]
    fn builds_image_task_endpoint_by_appending_task_id() {
        assert_eq!(
            build_image_task_endpoint("https://api.example.com/v1/images/edits/", "task 1"),
            "https://api.example.com/v1/images/edits/task%201"
        );
    }
}

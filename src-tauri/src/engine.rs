use anyhow::Result;
use chrono::Local;
use futures::{
    future::{select, Either},
    pin_mut,
};
use reqwest::Client;
use serde_json::json;
use std::{
    collections::{HashMap, HashSet},
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc,
    },
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, State};
use tokio::sync::{mpsc, Mutex, Notify, Semaphore};

use crate::{
    job_types::{
        BatchCompletedEvent, BatchDebugEvent, BatchProgressEvent, FailedItemSummary,
        GeneratedImageSummary, ImageBatchRequest, PromptComposeRequest, PromptComposeResponse,
        StartBatchResponse, TextDebugEvent, TextGenerationRequest, TextGenerationResponse,
        TextStreamEvent,
    },
    prompt_runtime::compose_prompt_runtime as compose_prompt_runtime_impl,
    providers::{
        generate_text_for_prompt, generate_text_for_prompt_streaming, poll_image_task_once,
        submit_images_for_prompt, ImageProviderOutcome,
    },
};

mod batch_scan;
mod image_batch_plan;
mod newapi;
mod output;
mod uploads;

pub use batch_scan::{move_failed_style_folders, scan_batch_product_folder};
use image_batch_plan::{
    build_image_work_items, classify_failure_type, expected_output_count_for_request,
    is_retryable_image_outer_error, is_waiting_timeout_error, sanitize_filename,
    should_retry_waiting_timeout, WAITING_TIMEOUT_RETRY_ATTEMPTS,
};
use newapi::NewApiUsageCacheEntry;
pub use newapi::{query_new_api_token_logs, query_new_api_token_usage, NewApiTokenUsageResponse};
use output::default_output_dir;
pub use output::{
    get_default_output_dir, get_persisted_save_path, list_recent_output_images,
    open_folder_in_explorer, set_persisted_save_path,
};
pub use uploads::{
    check_local_files_exist, cleanup_smart_template_reference_assets, cleanup_staged_uploads,
    copy_smart_template_reference_scheme_assets, delete_smart_template_reference_assets,
    import_generated_image_to_upload, prepare_batch_images, save_preview_image,
    save_smart_template_reference_asset, stage_uploaded_images,
};

// Submit-stage failures get one outer retry group. Parked/polling timeouts get one recovery attempt.
const OUTER_RETRY_ATTEMPTS: usize = 2;
const OUTER_RETRY_DELAY_SECS: u64 = 2;
const PARKING_RELEASE_SECS: u64 = 180;
const PARKING_POLL_INTERVAL_SECS: u64 = 5;
const PARKING_TIMEOUT_SECS: u64 = 1800;

#[derive(Default)]
pub struct JobRegistry {
    pub inner: Arc<Mutex<HashMap<String, Arc<JobControl>>>>,
    pub usage_cache: Arc<Mutex<HashMap<String, NewApiUsageCacheEntry>>>,
    pub usage_inflight: Arc<Mutex<HashMap<String, Arc<Notify>>>>,
}

pub struct JobControl {
    pub cancel: AtomicBool,
    pub notify: Notify,
    pub canceled_items: Mutex<HashSet<String>>,
    pub debug_tx: Option<mpsc::UnboundedSender<String>>,
}

impl JobControl {
    pub fn emit_api_debug(&self, line: impl Into<String>) {
        if let Some(tx) = &self.debug_tx {
            let _ = tx.send(line.into());
        }
    }
}

struct BatchRecorder {
    root_dir: PathBuf,
}

impl BatchRecorder {
    fn new(root_dir: PathBuf, batch_id: String) -> Result<Self> {
        fs::create_dir_all(root_dir.join("logs"))?;
        let _ = batch_id;
        Ok(Self { root_dir })
    }

    fn write_json(&self, file_name: &str, value: &serde_json::Value) -> Result<()> {
        fs::write(
            self.root_dir.join(file_name),
            serde_json::to_vec_pretty(value)?,
        )?;
        Ok(())
    }

    fn append_jsonl(&self, file_name: &str, value: &serde_json::Value) -> Result<()> {
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.root_dir.join(file_name))?;
        writeln!(file, "{}", serde_json::to_string(value)?)?;
        Ok(())
    }

    fn append_log_line(&self, line: &str) -> Result<()> {
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.root_dir.join("logs").join("runtime.log"))?;
        writeln!(file, "{}", line)?;
        Ok(())
    }
}

fn now_millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}

fn create_batch_id() -> String {
    format!("batch_{}", now_millis())
}

fn build_local_time_stem() -> String {
    Local::now().format("GH-%Y%m%d%H%M%S").to_string()
}

fn compute_next_file_sequence(root_dir: &Path, timestamp_stem: &str) -> usize {
    let mut max_suffix: Option<usize> = None;
    let prefix = format!("{}-", timestamp_stem);

    if let Ok(entries) = fs::read_dir(root_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            let Some(stem) = path.file_stem().and_then(|value| value.to_str()) else {
                continue;
            };

            if stem == timestamp_stem {
                max_suffix = Some(max_suffix.map_or(0, |current| current.max(0)));
                continue;
            }

            if let Some(rest) = stem.strip_prefix(&prefix) {
                if let Ok(value) = rest.parse::<usize>() {
                    max_suffix = Some(max_suffix.map_or(value, |current| current.max(value)));
                }
            }
        }
    }

    max_suffix.map_or(0, |value| value + 1)
}

fn build_file_path(
    root_dir: &Path,
    timestamp_stem: &str,
    sequence: usize,
    extension: &str,
) -> PathBuf {
    let stem = if sequence == 0 {
        timestamp_stem.to_string()
    } else {
        format!("{}-{}", timestamp_stem, sequence)
    };
    root_dir.join(format!("{}.{}", sanitize_filename(&stem), extension))
}

async fn emit_progress(app: &AppHandle, payload: &BatchProgressEvent) {
    let _ = app.emit("image-batch://progress", payload.clone());
}

async fn emit_completed(app: &AppHandle, payload: &BatchCompletedEvent) {
    let _ = app.emit("image-batch://completed", payload.clone());
}

async fn emit_debug(app: &AppHandle, payload: &BatchDebugEvent) {
    let _ = app.emit("image-batch://debug", payload.clone());
}

async fn record_debug(
    app: &AppHandle,
    recorder: &Arc<Mutex<BatchRecorder>>,
    batch_id: &str,
    line: String,
) {
    {
        let recorder = recorder.lock().await;
        let _ = recorder.append_log_line(&line);
    }
    emit_debug(
        app,
        &BatchDebugEvent {
            batch_id: batch_id.to_string(),
            line,
        },
    )
    .await;
}

async fn sleep_with_job_cancel(job_control: &JobControl, seconds: u64) -> bool {
    sleep_with_job_cancel_duration(job_control, std::time::Duration::from_secs(seconds)).await
}

async fn sleep_with_job_cancel_duration(
    job_control: &JobControl,
    duration: std::time::Duration,
) -> bool {
    let cancel = job_control.notify.notified();
    let sleep = tokio::time::sleep(duration);
    pin_mut!(cancel);
    pin_mut!(sleep);
    match select(cancel, sleep).await {
        Either::Left(_) => false,
        Either::Right(_) => true,
    }
}

async fn is_image_item_canceled(job_control: &JobControl, item_id: &str) -> bool {
    job_control.canceled_items.lock().await.contains(item_id)
}

pub async fn start_image_batch(
    app: AppHandle,
    state: State<'_, JobRegistry>,
    request: ImageBatchRequest,
) -> Result<StartBatchResponse, String> {
    if request.prompts.is_empty() {
        return Err("至少需要 1 条图片提示词".into());
    }

    let batch_id = request.batch_id.clone().unwrap_or_else(create_batch_id);
    let output_dir = if let Some(dir) = request
        .output_dir
        .as_ref()
        .filter(|dir| !dir.trim().is_empty())
    {
        PathBuf::from(dir)
    } else {
        default_output_dir(&app, &batch_id).map_err(|err| err.to_string())?
    };
    fs::create_dir_all(&output_dir).map_err(|err| err.to_string())?;
    let work_items = build_image_work_items(&request, &output_dir);
    if work_items.is_empty() {
        return Err("批量任务为空".into());
    }
    let batch_total = work_items.len() * expected_output_count_for_request(&request);

    let recorder = Arc::new(Mutex::new(
        BatchRecorder::new(output_dir.clone(), batch_id.clone()).map_err(|err| err.to_string())?,
    ));
    {
        let recorder = recorder.lock().await;
        recorder
      .write_json(
        "batch.json",
        &json!({
          "batchId": batch_id,
          "createdAtMs": now_millis(),
          "imageModel": request.image_model,
          "generationMode": request.generation_mode,
          "outputCount": request.output_count,
          "endpoint": request.endpoint,
          "aspectRatio": request.aspect_ratio,
          "resolution": request.resolution,
          "imageQuality": request.image_quality,
          "concurrency": request.concurrency.unwrap_or(1),
          "requestIntervalMs": request.request_interval_ms.unwrap_or(0),
          "totalItems": batch_total,
          "styleTaskCount": request.style_tasks.as_ref().map(|items| items.len()).unwrap_or(0),
          "outputDir": output_dir,
        }),
      )
      .map_err(|err| err.to_string())?;

        for item in &work_items {
            recorder
                .append_jsonl(
                    "queue.jsonl",
                    &json!({
                      "itemId": item.item_id,
                      "styleName": item.style_name,
                      "prompt": item.prompt,
                      "generationMode": request.generation_mode,
                      "outputCount": request.output_count.unwrap_or(1),
                      "aspectRatio": request.aspect_ratio,
                      "resolution": request.resolution,
                      "outputDir": item.output_dir
                    }),
                )
                .map_err(|err| err.to_string())?;
        }
    }

    let (debug_tx, mut debug_rx) = mpsc::unbounded_channel::<String>();
    let job_control = Arc::new(JobControl {
        cancel: AtomicBool::new(false),
        notify: Notify::new(),
        canceled_items: Mutex::new(HashSet::new()),
        debug_tx: Some(debug_tx),
    });
    state
        .inner
        .lock()
        .await
        .insert(batch_id.clone(), job_control.clone());

    let debug_app = app.clone();
    let debug_recorder = recorder.clone();
    let debug_batch_id = batch_id.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(line) = debug_rx.recv().await {
            record_debug(
                &debug_app,
                &debug_recorder,
                &debug_batch_id,
                format!("[api] {}", line),
            )
            .await;
        }
    });

    let app_handle = app.clone();
    let registry = state.inner.clone();
    let request_clone = request.clone();
    let work_items_clone = work_items.clone();
    let output_dir_string = output_dir.to_string_lossy().to_string();
    let response_batch_id = batch_id.clone();
    let response_output_dir = output_dir_string.clone();

    tauri::async_runtime::spawn(async move {
        let expected_output_per_item = expected_output_count_for_request(&request_clone);
        let total = work_items_clone.len() * expected_output_per_item;
        let client = match Client::builder()
            .use_native_tls()
            .timeout(std::time::Duration::from_secs(
                crate::providers::IMAGE_SUBMIT_REQUEST_TIMEOUT_SECS,
            ))
            .build()
        {
            Ok(client) => client,
            Err(err) => {
                let payload = BatchCompletedEvent {
                    batch_id: batch_id.clone(),
                    output_dir: output_dir_string.clone(),
                    total,
                    success: 0,
                    failed: total,
                    canceled: 0,
                    results: vec![],
                    failures: vec![FailedItemSummary {
                        item_id: "init".into(),
                        style_name: None,
                        error: format!("failed to create reqwest client: {}", err),
                        failure_type: "init".into(),
                        attempts: 1,
                    }],
                };
                emit_completed(&app_handle, &payload).await;
                registry.lock().await.remove(&batch_id);
                return;
            }
        };

        let concurrency = request_clone.concurrency.unwrap_or(1).max(1).min(16);
        let request_interval_ms = request_clone.request_interval_ms.unwrap_or(0);
        let semaphore = Arc::new(Semaphore::new(concurrency));
        let request_start_gate = Arc::new(Mutex::new(None::<Instant>));
        let success = Arc::new(AtomicUsize::new(0));
        let failed = Arc::new(AtomicUsize::new(0));
        let canceled = Arc::new(AtomicUsize::new(0));
        let running = Arc::new(AtomicUsize::new(0));
        let waiting = Arc::new(AtomicUsize::new(0));
        let completed = Arc::new(AtomicUsize::new(0));
        let results = Arc::new(Mutex::new(Vec::<GeneratedImageSummary>::new()));
        let failures = Arc::new(Mutex::new(Vec::<FailedItemSummary>::new()));
        let _prefix = request_clone
            .prefix
            .clone()
            .unwrap_or_else(|| "guanghe".into());
        let timestamp_stem = build_local_time_stem();
        let file_sequences = Arc::new(Mutex::new(HashMap::<String, usize>::new()));
        let style_semaphores = Arc::new(
            work_items_clone
                .iter()
                .filter_map(|item| item.style_name.clone())
                .collect::<HashSet<_>>()
                .into_iter()
                .map(|style_name| (style_name, Arc::new(Semaphore::new(1))))
                .collect::<HashMap<_, _>>(),
        );

        let mut handles = Vec::with_capacity(total);

        for (index, work_item) in work_items_clone.iter().cloned().enumerate() {
            let request = request_clone.clone();
            let recorder = recorder.clone();
            let app = app_handle.clone();
            let batch_id_inner = batch_id.clone();
            let job_control = job_control.clone();
            let semaphore = semaphore.clone();
            let success_ref = success.clone();
            let failed_ref = failed.clone();
            let canceled_ref = canceled.clone();
            let running_ref = running.clone();
            let waiting_ref = waiting.clone();
            let completed_ref = completed.clone();
            let results_ref = results.clone();
            let failures_ref = failures.clone();
            let client_ref = client.clone();
            let timestamp_stem = timestamp_stem.clone();
            let file_sequences = file_sequences.clone();
            let request_start_gate = request_start_gate.clone();
            let style_semaphores = style_semaphores.clone();

            handles.push(tauri::async_runtime::spawn(async move {
        let _style_permit = if request.style_tasks.as_ref().is_some_and(|items| !items.is_empty()) {
          match work_item
            .style_name
            .as_ref()
            .and_then(|style_name| style_semaphores.get(style_name))
          {
            Some(style_semaphore) => Some(style_semaphore.clone().acquire_owned().await.unwrap()),
            None => None,
          }
        } else {
          None
        };
        let permit = semaphore.acquire_owned().await.unwrap();
        let mut permit_guard = Some(permit);
        let mut released_from_running = false;
        let mut request = request;
        request.product_images = work_item.product_images.clone();
        request.reference_images = work_item.reference_images.clone();
        request.product_image_paths = work_item.product_image_paths.clone();
        request.reference_image_paths = work_item.reference_image_paths.clone();
        let expected_output_count = expected_output_count_for_request(&request);
        let item_id = work_item.item_id.clone();
        if job_control.cancel.load(Ordering::Relaxed) {
          canceled_ref.fetch_add(expected_output_count, Ordering::Relaxed);
          completed_ref.fetch_add(expected_output_count, Ordering::Relaxed);
          return;
        }
        if is_image_item_canceled(&job_control, &item_id).await {
          canceled_ref.fetch_add(expected_output_count, Ordering::Relaxed);
          completed_ref.fetch_add(expected_output_count, Ordering::Relaxed);
          return;
        }

        running_ref.fetch_add(1, Ordering::Relaxed);
        let request_id = format!("{}-img-{}", batch_id_inner, index + 1);
        let item_output_dir = work_item.output_dir.clone();
        let style_log_segment = work_item.style_name.as_deref().map(|name| format!(" style={}", name)).unwrap_or_default();
        let started_at = Instant::now();
        if (request.generation_mode == "concurrent" || request.style_tasks.as_ref().is_some_and(|items| !items.is_empty())) && request_interval_ms > 0 {
          let mut last_started = request_start_gate.lock().await;
          if let Some(previous_started_at) = *last_started {
            let elapsed = previous_started_at.elapsed();
            let required_gap = std::time::Duration::from_millis(request_interval_ms);
            if elapsed < required_gap {
              let should_continue = sleep_with_job_cancel_duration(&job_control, required_gap - elapsed).await;
              if !should_continue {
                running_ref.fetch_sub(1, Ordering::Relaxed);
                drop(permit_guard.take());
                canceled_ref.fetch_add(expected_output_count, Ordering::Relaxed);
                completed_ref.fetch_add(expected_output_count, Ordering::Relaxed);
                return;
              }
            }
          }
          *last_started = Some(Instant::now());
        }
        record_debug(
          &app,
          &recorder,
          &batch_id_inner,
            format!(
            "[{}] request-start item={} promptChars={} productImages={} referenceImages={} expectedOutputCount={} requestIntervalMs={} submitTimeout={}s innerImageAttempts={} outerAttempts={} parkAfter={}s parkTimeout={}s {}",
            request_id,
            item_id,
            work_item.prompt.chars().count(),
            request.product_image_paths.len().max(request.product_images.len()),
            request.reference_image_paths.len().max(request.reference_images.len()),
            expected_output_count,
            request_interval_ms,
            crate::providers::IMAGE_SUBMIT_REQUEST_TIMEOUT_SECS,
            crate::providers::IMAGE_CREATE_RETRY_ATTEMPTS,
            OUTER_RETRY_ATTEMPTS,
            PARKING_RELEASE_SECS,
            PARKING_TIMEOUT_SECS,
            crate::providers::resolve_request_debug_summary(&request)
          ),
        ).await;
        if let Some(style_name) = work_item.style_name.as_ref() {
          record_debug(
            &app,
            &recorder,
            &batch_id_inner,
            format!("[{}] style-start item={} style={}", request_id, item_id, style_name),
          ).await;
        }

        let mut task_result = Err(anyhow::anyhow!("image task did not start"));
        let mut outer_attempt = 0usize;
        let mut waiting_timeout_retries = 0usize;
        while outer_attempt < OUTER_RETRY_ATTEMPTS {
          outer_attempt += 1;
          record_debug(
            &app,
            &recorder,
            &batch_id_inner,
            format!(
              "[{}] outer-attempt-start item={} outerAttempt={}/{}",
              request_id,
              item_id,
              outer_attempt,
              OUTER_RETRY_ATTEMPTS
            ),
          ).await;
          record_debug(
            &app,
            &recorder,
            &batch_id_inner,
            format!("[{}] provider-awaiting-response item={}", request_id, item_id),
          ).await;
          emit_progress(&app, &BatchProgressEvent {
            batch_id: batch_id_inner.clone(),
            total,
            queued: total.saturating_sub(completed_ref.load(Ordering::Relaxed) + running_ref.load(Ordering::Relaxed)),
            waiting: waiting_ref.load(Ordering::Relaxed),
            running: running_ref.load(Ordering::Relaxed),
            success: success_ref.load(Ordering::Relaxed),
            failed: failed_ref.load(Ordering::Relaxed),
            canceled: canceled_ref.load(Ordering::Relaxed),
            completed: completed_ref.load(Ordering::Relaxed),
            latest_result: None,
            latest_error: None,
          }).await;
          let mut parked_this_attempt = false;
          let provider_outcome = submit_images_for_prompt(
            &client_ref,
            &job_control,
            &request_id,
            &request,
            &work_item.prompt,
          )
          .await;
          task_result = match provider_outcome {
            Ok(ImageProviderOutcome::Images(images)) => Ok(images),
            Ok(ImageProviderOutcome::Polling(task)) => {
              record_debug(
                &app,
                &recorder,
                &batch_id_inner,
                format!(
                  "[{}] provider-polling-start item={}{} taskId={}",
                  request_id,
                  item_id,
                  style_log_segment,
                  task.task_id
                ),
              ).await;
              let poll_started_at = Instant::now();
              let mut poll_attempt = 0usize;
              let mut consecutive_poll_failures = 0usize;
              loop {
                if job_control.cancel.load(Ordering::Relaxed) {
                  break Err(anyhow::anyhow!("request canceled"));
                }
                if is_image_item_canceled(&job_control, &item_id).await {
                  break Err(anyhow::anyhow!("request canceled"));
                }

                let elapsed_secs = poll_started_at.elapsed().as_secs();
                if elapsed_secs >= PARKING_TIMEOUT_SECS {
                  record_debug(
                    &app,
                    &recorder,
                    &batch_id_inner,
                    format!(
                      "[{}] provider-parking-timeout item={}{} taskId={} timeout={}s",
                      request_id,
                      item_id,
                      style_log_segment,
                      task.task_id,
                      PARKING_TIMEOUT_SECS
                    ),
                  ).await;
                  break Err(anyhow::anyhow!("waiting timeout after {}s", PARKING_TIMEOUT_SECS));
                }

                if !parked_this_attempt && elapsed_secs >= PARKING_RELEASE_SECS {
                  parked_this_attempt = true;
                  waiting_ref.fetch_add(expected_output_count, Ordering::Relaxed);
                  if !released_from_running {
                    running_ref.fetch_sub(1, Ordering::Relaxed);
                    released_from_running = true;
                    drop(permit_guard.take());
                  }
                  record_debug(
                    &app,
                    &recorder,
                    &batch_id_inner,
                    format!(
                      "[{}] provider-parked item={}{} taskId={} releaseAfter={}s pollInterval={}s timeout={}s",
                      request_id,
                      item_id,
                      style_log_segment,
                      task.task_id,
                      PARKING_RELEASE_SECS,
                      PARKING_POLL_INTERVAL_SECS,
                      PARKING_TIMEOUT_SECS
                    ),
                  ).await;
                  emit_progress(&app, &BatchProgressEvent {
                    batch_id: batch_id_inner.clone(),
                    total,
                    queued: total.saturating_sub(completed_ref.load(Ordering::Relaxed) + running_ref.load(Ordering::Relaxed)),
                    waiting: waiting_ref.load(Ordering::Relaxed),
                    running: running_ref.load(Ordering::Relaxed),
                    success: success_ref.load(Ordering::Relaxed),
                    failed: failed_ref.load(Ordering::Relaxed),
                    canceled: canceled_ref.load(Ordering::Relaxed),
                    completed: completed_ref.load(Ordering::Relaxed),
                    latest_result: None,
                    latest_error: None,
                  }).await;
                }

                poll_attempt += 1;
                record_debug(
                  &app,
                  &recorder,
                  &batch_id_inner,
                  format!(
                    "[{}] provider-polling-check item={}{} taskId={} pollAttempt={} elapsed={}s interval={}s",
                    request_id,
                    item_id,
                    style_log_segment,
                    task.task_id,
                    poll_attempt,
                    elapsed_secs,
                    PARKING_POLL_INTERVAL_SECS
                  ),
                ).await;

                match poll_image_task_once(&client_ref, &job_control, &request_id, &task).await {
                  Ok(Some(images)) => {
                    if parked_this_attempt {
                      record_debug(
                        &app,
                        &recorder,
                        &batch_id_inner,
                        format!(
                          "[{}] provider-unparked-ok item={}{} taskId={} images={} waited={}s",
                          request_id,
                          item_id,
                          style_log_segment,
                          task.task_id,
                          images.len(),
                          poll_started_at.elapsed().as_secs()
                        ),
                      ).await;
                    }
                    break Ok(images);
                  }
                  Ok(None) => {
                    consecutive_poll_failures = 0;
                    record_debug(
                      &app,
                      &recorder,
                      &batch_id_inner,
                      format!(
                        "[{}] provider-polling-pending item={}{} taskId={} pollAttempt={}",
                        request_id,
                        item_id,
                        style_log_segment,
                        task.task_id,
                        poll_attempt
                      ),
                    ).await;
                    let should_continue = sleep_with_job_cancel(&job_control, PARKING_POLL_INTERVAL_SECS).await;
                    if !should_continue {
                      break Err(anyhow::anyhow!("request canceled"));
                    }
                  }
                  Err(err) => {
                    let error_message = err.to_string();
                    if error_message.to_ascii_lowercase().contains("polling task transient failed:")
                      && consecutive_poll_failures + 1 < crate::providers::IMAGE_CREATE_RETRY_ATTEMPTS
                    {
                      consecutive_poll_failures += 1;
                      record_debug(
                        &app,
                        &recorder,
                        &batch_id_inner,
                        format!(
                          "[{}] provider-poll-transient-failed item={}{} taskId={} pollRetry={}/{} error={}",
                          request_id,
                          item_id,
                          style_log_segment,
                          task.task_id,
                          consecutive_poll_failures,
                          crate::providers::IMAGE_CREATE_RETRY_ATTEMPTS,
                          error_message
                        ),
                      ).await;
                      let should_continue = sleep_with_job_cancel(&job_control, PARKING_POLL_INTERVAL_SECS).await;
                      if !should_continue {
                        break Err(anyhow::anyhow!("request canceled"));
                      }
                      continue;
                    }
                    if parked_this_attempt {
                      record_debug(
                        &app,
                        &recorder,
                        &batch_id_inner,
                        format!(
                          "[{}] provider-unparked-failed item={}{} taskId={} waited={}s error={}",
                          request_id,
                          item_id,
                          style_log_segment,
                          task.task_id,
                          poll_started_at.elapsed().as_secs(),
                          error_message
                        ),
                      ).await;
                    }
                    break Err(err);
                  }
                }
              }
            }
            Err(err) => Err(err),
          };
          if parked_this_attempt {
            waiting_ref.fetch_sub(expected_output_count, Ordering::Relaxed);
          }
          match &task_result {
            Ok(images) => {
              record_debug(
                &app,
                &recorder,
                &batch_id_inner,
                format!("[{}] provider-response-ok item={} images={}", request_id, item_id, images.len()),
              ).await;
              break
            },
            Err(err) => {
              let error_message = err.to_string();
              if job_control.cancel.load(Ordering::Relaxed) || error_message.contains("request canceled") {
                break;
              }
              let is_waiting_timeout = is_waiting_timeout_error(&error_message);
              record_debug(
                &app,
                &recorder,
                &batch_id_inner,
                format!(
              "[{}] outer-attempt-failed item={}{} outerAttempt={}/{} error={}",
              request_id,
              item_id,
              style_log_segment,
              outer_attempt,
              OUTER_RETRY_ATTEMPTS,
              err
                ),
              ).await;
              if is_waiting_timeout {
                if should_retry_waiting_timeout(&error_message, waiting_timeout_retries)
                  && outer_attempt < OUTER_RETRY_ATTEMPTS
                {
                  waiting_timeout_retries += 1;
                  record_debug(
                    &app,
                    &recorder,
                    &batch_id_inner,
                    format!(
                      "[{}] waiting-timeout-retry item={}{} retry={}/{}",
                      request_id,
                      item_id,
                      style_log_segment,
                      waiting_timeout_retries,
                      WAITING_TIMEOUT_RETRY_ATTEMPTS
                    ),
                  ).await;
                } else {
                  break;
                }
              } else if !is_retryable_image_outer_error(&error_message) {
                break;
              }
              if outer_attempt < OUTER_RETRY_ATTEMPTS {
                let should_continue = sleep_with_job_cancel(&job_control, OUTER_RETRY_DELAY_SECS).await;
                if !should_continue {
                  task_result = Err(anyhow::anyhow!("request canceled"));
                  break;
                }
              }
            }
          }
        }
        if !released_from_running {
          running_ref.fetch_sub(1, Ordering::Relaxed);
          drop(permit_guard.take());
        }

        match task_result {
          Ok(images) => {
            if is_image_item_canceled(&job_control, &item_id).await {
              canceled_ref.fetch_add(expected_output_count, Ordering::Relaxed);
              completed_ref.fetch_add(expected_output_count, Ordering::Relaxed);
              let canceled_item = FailedItemSummary {
                item_id: item_id.clone(),
                style_name: work_item.style_name.clone(),
                failure_type: "canceled".into(),
                error: "request canceled".into(),
                attempts: outer_attempt.max(1),
              };
              let progress = BatchProgressEvent {
                batch_id: batch_id_inner.clone(),
                total,
                queued: total.saturating_sub(completed_ref.load(Ordering::Relaxed) + running_ref.load(Ordering::Relaxed)),
                waiting: waiting_ref.load(Ordering::Relaxed),
                running: running_ref.load(Ordering::Relaxed),
                success: success_ref.load(Ordering::Relaxed),
                failed: failed_ref.load(Ordering::Relaxed),
                canceled: canceled_ref.load(Ordering::Relaxed),
                completed: completed_ref.load(Ordering::Relaxed),
                latest_result: None,
                latest_error: Some(canceled_item),
              };
              emit_progress(&app, &progress).await;
              return;
            }
            if let Err(err) = fs::create_dir_all(&item_output_dir) {
              let error = format!("failed to create output folder: {}", err);
              let failed_item = FailedItemSummary {
                item_id: item_id.clone(),
                style_name: work_item.style_name.clone(),
                failure_type: classify_failure_type(&error).into(),
                error,
                attempts: 1,
              };
              failed_ref.fetch_add(expected_output_count, Ordering::Relaxed);
              completed_ref.fetch_add(expected_output_count, Ordering::Relaxed);
              failures_ref.lock().await.push(failed_item.clone());
              let progress = BatchProgressEvent {
                batch_id: batch_id_inner.clone(),
                total,
                queued: total.saturating_sub(completed_ref.load(Ordering::Relaxed) + running_ref.load(Ordering::Relaxed)),
                waiting: waiting_ref.load(Ordering::Relaxed),
                running: running_ref.load(Ordering::Relaxed),
                success: success_ref.load(Ordering::Relaxed),
                failed: failed_ref.load(Ordering::Relaxed),
                canceled: canceled_ref.load(Ordering::Relaxed),
                completed: completed_ref.load(Ordering::Relaxed),
                latest_result: None,
                latest_error: Some(failed_item),
              };
              emit_progress(&app, &progress).await;
              return;
            }
            for (image_index, image) in images.iter().take(expected_output_count).enumerate() {
              let save_stage_started_at = Instant::now();
              let file_index = {
                let mut sequences = file_sequences.lock().await;
                let key = item_output_dir.to_string_lossy().to_string();
                let entry = sequences.entry(key).or_insert_with(|| compute_next_file_sequence(&item_output_dir, &timestamp_stem));
                let value = *entry;
                *entry += 1;
                value
              };
              let file_path = build_file_path(
                &item_output_dir,
                &timestamp_stem,
                file_index,
                &image.extension
              );
              let temp_path = file_path.with_extension(format!("{}.tmp", image.extension));
              let write_started_at = Instant::now();
              if let Err(err) = fs::write(&temp_path, &image.bytes).and_then(|_| fs::rename(&temp_path, &file_path)) {
                let write_elapsed_ms = write_started_at.elapsed().as_millis();
                let error = format!("failed to save image: {}", err);
                record_debug(
                  &app,
                  &recorder,
                  &batch_id_inner,
                  format!(
                    "[{}] image-save-failed item={} imageIndex={} bytes={} dimensions=skipped writeElapsedMs={} totalSaveElapsedMs={} error={}",
                    request_id,
                    item_id,
                    image_index + 1,
                    image.bytes.len(),
                    write_elapsed_ms,
                    save_stage_started_at.elapsed().as_millis(),
                    error
                  ),
                ).await;
                let failed_item = FailedItemSummary {
                  item_id: item_id.clone(),
                  style_name: work_item.style_name.clone(),
                  failure_type: classify_failure_type(&error).into(),
                  error,
                  attempts: 1,
                };
                failed_ref.fetch_add(1, Ordering::Relaxed);
                completed_ref.fetch_add(1, Ordering::Relaxed);
                failures_ref.lock().await.push(failed_item.clone());
                {
                  let recorder = recorder.lock().await;
                  let _ = recorder.append_jsonl("failures.jsonl", &json!(failed_item));
                }
                let progress = BatchProgressEvent {
                  batch_id: batch_id_inner.clone(),
                  total,
                  queued: total.saturating_sub(completed_ref.load(Ordering::Relaxed) + running_ref.load(Ordering::Relaxed)),
                  waiting: waiting_ref.load(Ordering::Relaxed),
                  running: running_ref.load(Ordering::Relaxed),
                  success: success_ref.load(Ordering::Relaxed),
                  failed: failed_ref.load(Ordering::Relaxed),
                  canceled: canceled_ref.load(Ordering::Relaxed),
                  completed: completed_ref.load(Ordering::Relaxed),
                  latest_result: None,
                  latest_error: Some(failed_item),
                };
                emit_progress(&app, &progress).await;
                continue;
              }
              let write_elapsed_ms = write_started_at.elapsed().as_millis();

              let summary = GeneratedImageSummary {
                item_id: item_id.clone(),
                style_name: work_item.style_name.clone(),
                file_path: file_path.to_string_lossy().to_string(),
                file_name: file_path.file_name().map(|value| value.to_string_lossy().to_string()).unwrap_or_default(),
                folder_name: file_path.parent().and_then(|value| value.file_name()).map(|value| value.to_string_lossy().to_string()).unwrap_or_default(),
                mime_type: image.mime_type.clone(),
                duration_ms: started_at.elapsed().as_millis(),
              };
              success_ref.fetch_add(1, Ordering::Relaxed);
              completed_ref.fetch_add(1, Ordering::Relaxed);
              results_ref.lock().await.push(summary.clone());
              record_debug(
                &app,
                &recorder,
                &batch_id_inner,
                format!(
                  "[{}] image-saved item={} imageIndex={} mime={} bytes={} actualDimensions=skipped writeElapsedMs={} totalSaveElapsedMs={} file={}",
                  request_id,
                  item_id,
                  image_index + 1,
                  image.mime_type,
                  image.bytes.len(),
                  write_elapsed_ms,
                  save_stage_started_at.elapsed().as_millis(),
                  summary.file_path
                ),
              ).await;
              {
                let recorder = recorder.lock().await;
                let _ = recorder.append_jsonl("results.jsonl", &json!(summary));
              }
              let progress = BatchProgressEvent {
                batch_id: batch_id_inner.clone(),
                total,
                queued: total.saturating_sub(completed_ref.load(Ordering::Relaxed) + running_ref.load(Ordering::Relaxed)),
                waiting: waiting_ref.load(Ordering::Relaxed),
                running: running_ref.load(Ordering::Relaxed),
                success: success_ref.load(Ordering::Relaxed),
                failed: failed_ref.load(Ordering::Relaxed),
                canceled: canceled_ref.load(Ordering::Relaxed),
                completed: completed_ref.load(Ordering::Relaxed),
                latest_result: Some(summary),
                latest_error: None,
              };
              emit_progress(&app, &progress).await;
            }

            let missing_count = expected_output_count.saturating_sub(images.len());
            if missing_count > 0 {
              failed_ref.fetch_add(missing_count, Ordering::Relaxed);
              completed_ref.fetch_add(missing_count, Ordering::Relaxed);
              let error = format!("model returned fewer images than requested: expected {}, got {}", expected_output_count, images.len());
              let failed_item = FailedItemSummary {
                item_id: item_id.clone(),
                style_name: work_item.style_name.clone(),
                failure_type: classify_failure_type(&error).into(),
                error,
                attempts: outer_attempt.max(1),
              };
              failures_ref.lock().await.push(failed_item.clone());
              record_debug(
                &app,
                &recorder,
                &batch_id_inner,
                format!(
                  "[{}] image-count-mismatch item={}{} expected={} got={}",
                  request_id,
                  item_id,
                  style_log_segment,
                  expected_output_count,
                  images.len()
                ),
              ).await;
              {
                let recorder = recorder.lock().await;
                let _ = recorder.append_jsonl("failures.jsonl", &json!(failed_item));
              }
              let progress = BatchProgressEvent {
                batch_id: batch_id_inner.clone(),
                total,
                queued: total.saturating_sub(completed_ref.load(Ordering::Relaxed) + running_ref.load(Ordering::Relaxed)),
                waiting: waiting_ref.load(Ordering::Relaxed),
                running: running_ref.load(Ordering::Relaxed),
                success: success_ref.load(Ordering::Relaxed),
                failed: failed_ref.load(Ordering::Relaxed),
                canceled: canceled_ref.load(Ordering::Relaxed),
                completed: completed_ref.load(Ordering::Relaxed),
                latest_result: None,
                latest_error: Some(failed_item),
              };
              emit_progress(&app, &progress).await;
            }
          }
          Err(err) => {
            let is_canceled = job_control.cancel.load(Ordering::Relaxed) || is_image_item_canceled(&job_control, &item_id).await || err.to_string().contains("request canceled");
            if is_canceled {
              canceled_ref.fetch_add(expected_output_count, Ordering::Relaxed);
            } else {
              failed_ref.fetch_add(expected_output_count, Ordering::Relaxed);
            }
            completed_ref.fetch_add(expected_output_count, Ordering::Relaxed);
            let error = err.to_string();
            let failed_item = FailedItemSummary {
              item_id: item_id.clone(),
              style_name: work_item.style_name.clone(),
              failure_type: classify_failure_type(&error).into(),
              error,
              attempts: outer_attempt.max(1),
            };
            failures_ref.lock().await.push(failed_item.clone());
            record_debug(
              &app,
              &recorder,
              &batch_id_inner,
              format!(
                "[{}] request-failed item={}{} error={}",
                request_id,
                item_id,
                style_log_segment,
                failed_item.error
              ),
            ).await;
            {
              let recorder = recorder.lock().await;
              let _ = recorder.append_jsonl("failures.jsonl", &json!(failed_item));
            }
            let progress = BatchProgressEvent {
              batch_id: batch_id_inner.clone(),
              total,
              queued: total.saturating_sub(completed_ref.load(Ordering::Relaxed) + running_ref.load(Ordering::Relaxed)),
              waiting: waiting_ref.load(Ordering::Relaxed),
              running: running_ref.load(Ordering::Relaxed),
              success: success_ref.load(Ordering::Relaxed),
              failed: failed_ref.load(Ordering::Relaxed),
              canceled: canceled_ref.load(Ordering::Relaxed),
              completed: completed_ref.load(Ordering::Relaxed),
              latest_result: None,
              latest_error: Some(failed_item),
            };
            emit_progress(&app, &progress).await;
          }
        }
      }));
        }

        for handle in handles {
            let _ = handle.await;
        }

        let final_results = results.lock().await.clone();
        let final_failures = failures.lock().await.clone();
        let mut style_total_counts = HashMap::<String, usize>::new();
        for item in &work_items_clone {
            if let Some(style_name) = item.style_name.as_ref() {
                *style_total_counts.entry(style_name.clone()).or_insert(0) +=
                    expected_output_count_for_request(&request_clone);
            }
        }
        let mut style_success_counts = HashMap::<String, usize>::new();
        for result in &final_results {
            if let Some(style_name) = result.style_name.as_ref() {
                *style_success_counts.entry(style_name.clone()).or_insert(0) += 1;
            }
        }
        let mut style_failure_types = HashMap::<String, String>::new();
        let mut style_failure_counts = HashMap::<String, usize>::new();
        for failure in &final_failures {
            if let Some(style_name) = failure.style_name.as_ref() {
                *style_failure_counts.entry(style_name.clone()).or_insert(0) += 1;
                style_failure_types
                    .entry(style_name.clone())
                    .and_modify(|current| {
                        if *current != "safety" && failure.failure_type == "safety" {
                            *current = failure.failure_type.clone();
                        }
                    })
                    .or_insert_with(|| failure.failure_type.clone());
            }
        }
        let failed_styles = style_failure_counts
            .iter()
            .filter_map(|(style, failed_count)| {
                let total_count = style_total_counts.get(style).copied().unwrap_or(0);
                let success_count = style_success_counts.get(style).copied().unwrap_or(0);
                if total_count > 0 && success_count == 0 && *failed_count >= total_count {
                    Some((
                        style.clone(),
                        style_failure_types
                            .get(style)
                            .cloned()
                            .unwrap_or_else(|| "error".into()),
                    ))
                } else {
                    None
                }
            })
            .collect::<Vec<_>>();
        for (style_name, failed_count) in &style_failure_counts {
            let total_count = style_total_counts.get(style_name).copied().unwrap_or(0);
            let success_count = style_success_counts.get(style_name).copied().unwrap_or(0);
            if success_count > 0 && *failed_count > 0 {
                record_debug(
          &app_handle,
          &recorder,
          &batch_id,
          format!(
            "[{}] failed-style-marked style={} reason=partial-failure success={} failed={} total={} action=manual-move-required",
            batch_id,
            style_name,
            success_count,
            failed_count,
            total_count
          ),
        ).await;
            }
        }
        for (style_name, failure_type) in failed_styles {
            record_debug(
                &app_handle,
                &recorder,
                &batch_id,
                format!(
                    "[{}] failed-style-marked style={} type={} action=manual-move-required",
                    batch_id, style_name, failure_type
                ),
            )
            .await;
        }
        let progress_json = json!({
          "queued": total.saturating_sub(completed.load(Ordering::Relaxed)),
          "waiting": waiting.load(Ordering::Relaxed),
          "running": running.load(Ordering::Relaxed),
          "success": success.load(Ordering::Relaxed),
          "failed": failed.load(Ordering::Relaxed),
          "canceled": canceled.load(Ordering::Relaxed),
          "completed": completed.load(Ordering::Relaxed)
        });
        {
            let recorder = recorder.lock().await;
            let _ = recorder.write_json("progress.json", &progress_json);
        }
        record_debug(
            &app_handle,
            &recorder,
            &batch_id,
            format!(
                "[{}] batch-completed success={} failed={} canceled={} total={}",
                batch_id,
                success.load(Ordering::Relaxed),
                failed.load(Ordering::Relaxed),
                canceled.load(Ordering::Relaxed),
                total
            ),
        )
        .await;

        let payload = BatchCompletedEvent {
            batch_id: batch_id.clone(),
            output_dir: output_dir_string.clone(),
            total,
            success: success.load(Ordering::Relaxed),
            failed: failed.load(Ordering::Relaxed),
            canceled: canceled.load(Ordering::Relaxed),
            results: final_results,
            failures: final_failures,
        };
        emit_completed(&app_handle, &payload).await;
        registry.lock().await.remove(&batch_id);
    });

    Ok(StartBatchResponse {
        batch_id: response_batch_id,
        output_dir: response_output_dir,
    })
}

pub async fn run_text_generation(
    app: AppHandle,
    state: State<'_, JobRegistry>,
    request: TextGenerationRequest,
) -> Result<TextGenerationResponse, String> {
    let (debug_tx, mut debug_rx) = mpsc::unbounded_channel::<String>();
    let job_control = Arc::new(JobControl {
        cancel: AtomicBool::new(false),
        notify: Notify::new(),
        canceled_items: Mutex::new(HashSet::new()),
        debug_tx: Some(debug_tx),
    });
    state
        .inner
        .lock()
        .await
        .insert(request.request_id.clone(), job_control.clone());
    let debug_app = app.clone();
    let debug_request_id = request.request_id.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(line) = debug_rx.recv().await {
            let _ = debug_app.emit(
                "text-generation://debug",
                TextDebugEvent {
                    request_id: debug_request_id.clone(),
                    line,
                },
            );
        }
    });

    let result = async {
        let timeout = std::time::Duration::from_millis(
            request.timeout_ms.unwrap_or(180_000).clamp(10_000, 600_000),
        );
        let client = Client::builder()
            .timeout(timeout)
            .build()
            .map_err(|err| err.to_string())?;
        let request_id = request.request_id.clone();
        let stream_enabled = request.stream.unwrap_or(false);
        let app_for_stream = app.clone();
        let text_result = if stream_enabled {
            generate_text_for_prompt_streaming(
                &client,
                &job_control,
                &request.request_id,
                &request,
                move |delta| {
                    let _ = app_for_stream.emit(
                        "text-generation://stream",
                        TextStreamEvent {
                            request_id: request_id.clone(),
                            delta,
                            done: false,
                            error: None,
                        },
                    );
                },
            )
            .await
        } else {
            generate_text_for_prompt(&client, &job_control, &request.request_id, &request).await
        };
        text_result
            .map(|text| TextGenerationResponse {
                request_id: request.request_id.clone(),
                text,
            })
            .map_err(|err| err.to_string())
    }
    .await;

    let _ = app.emit(
        "text-generation://stream",
        TextStreamEvent {
            request_id: request.request_id.clone(),
            delta: String::new(),
            done: true,
            error: result.as_ref().err().cloned(),
        },
    );

    state.inner.lock().await.remove(&request.request_id);
    result
}

pub fn compose_prompt_runtime(
    request: PromptComposeRequest,
) -> Result<PromptComposeResponse, String> {
    compose_prompt_runtime_impl(request)
}

pub async fn stop_image_batch(
    state: State<'_, JobRegistry>,
    batch_id: String,
) -> Result<(), String> {
    let guard = state.inner.lock().await;
    let job = guard
        .get(&batch_id)
        .ok_or_else(|| "batch not found".to_string())?;
    job.cancel.store(true, Ordering::Relaxed);
    job.notify.notify_waiters();
    Ok(())
}

pub async fn stop_image_item(
    state: State<'_, JobRegistry>,
    batch_id: String,
    item_id: String,
) -> Result<(), String> {
    let guard = state.inner.lock().await;
    let job = guard
        .get(&batch_id)
        .ok_or_else(|| "batch not found".to_string())?;
    job.canceled_items.lock().await.insert(item_id);
    Ok(())
}

pub async fn cancel_text_generation(
    state: State<'_, JobRegistry>,
    request_id: String,
) -> Result<(), String> {
    if let Some(job) = state.inner.lock().await.get(&request_id).cloned() {
        job.cancel.store(true, Ordering::Relaxed);
        job.notify.notify_waiters();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        is_retryable_image_outer_error, scan_batch_product_folder, should_retry_waiting_timeout,
        OUTER_RETRY_ATTEMPTS, PARKING_RELEASE_SECS, PARKING_TIMEOUT_SECS,
    };
    use std::{
        fs,
        path::PathBuf,
        time::{SystemTime, UNIX_EPOCH},
    };

    fn unique_temp_dir(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("guang-{}-{}", name, stamp))
    }

    fn write_file(path: &PathBuf, content: &str) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(path, content).unwrap();
    }

    #[test]
    fn image_outer_retry_allows_transient_status_codes() {
        assert!(is_retryable_image_outer_error(
            "https://api.example.com/images -> 429: upstream busy"
        ));
        assert!(is_retryable_image_outer_error(
            "[ProviderRetryDebug]\nattempt=10/10 status=503 body=thread full"
        ));
        assert!(is_retryable_image_outer_error(
            "image request failed: HTTP 500 Internal Server Error"
        ));
        assert!(is_retryable_image_outer_error(
            "upstream returned status code 504 while creating image"
        ));
        assert!(is_retryable_image_outer_error(
            "{\"status\": 503, \"message\": \"service unavailable\"}"
        ));
    }

    #[test]
    fn image_retry_policy_uses_one_outer_retry_group() {
        assert_eq!(OUTER_RETRY_ATTEMPTS, 2);
        assert_eq!(PARKING_RELEASE_SECS, 180);
        assert_eq!(
            crate::providers::IMAGE_SUBMIT_REQUEST_TIMEOUT_SECS,
            PARKING_TIMEOUT_SECS
        );
        assert!(PARKING_RELEASE_SECS < crate::providers::IMAGE_SUBMIT_REQUEST_TIMEOUT_SECS);
    }

    #[test]
    fn image_outer_retry_rejects_ambiguous_multipart_network_errors() {
        assert!(is_retryable_image_outer_error(
            "https://api.example.com/images request failed: error sending request"
        ));
        assert!(!is_retryable_image_outer_error(
            "https://api.example.com/images multipart request failed: timeout"
        ));
    }

    #[test]
    fn image_outer_retry_rejects_non_transient_response_parse_errors() {
        assert!(!is_retryable_image_outer_error(
            "https://api.example.com/images returned invalid JSON: expected value"
        ));
        assert!(!is_retryable_image_outer_error(
            "no valid images extracted from model response"
        ));
        assert!(!is_retryable_image_outer_error(
            "waiting timeout after 1800s"
        ));
    }

    #[test]
    fn image_outer_retry_allows_error_code_after_waiting_area() {
        assert!(is_retryable_image_outer_error(
            "[req] provider-unparked-failed waited=180s error=https://api.example.com/images -> 504: upstream timeout"
        ));
    }

    #[test]
    fn image_outer_retry_allows_polling_task_failures() {
        assert!(is_retryable_image_outer_error(
            "polling task transient failed: task_id=abc model=gpt-image-1 status=504 body=timeout"
        ));
        assert!(is_retryable_image_outer_error(
            "polling task failed: task_id=abc model=gpt-image-1 task_status=failed message=upstream failed"
        ));
        assert!(!is_retryable_image_outer_error(
            "polling task non_retryable_failed: task_id=abc model=gpt-image-1 status=401 body=unauthorized"
        ));
    }

    #[test]
    fn image_outer_retry_waiting_timeout_retries_once_only() {
        assert!(should_retry_waiting_timeout(
            "waiting timeout after 1800s",
            0
        ));
        assert!(!should_retry_waiting_timeout(
            "waiting timeout after 1800s",
            1
        ));
        assert!(!should_retry_waiting_timeout(
            "no valid images extracted",
            0
        ));
    }

    #[test]
    fn scan_batch_product_folder_groups_style_inputs() {
        let root = unique_temp_dir("scan-groups");
        write_file(&root.join("root-ignored.jpg"), "ignored");
        write_file(&root.join("款式A").join("a.jpg"), "product-a");
        write_file(
            &root.join("款式A").join("nested").join("ignored.png"),
            "nested",
        );
        write_file(&root.join("款式A").join("参考").join("ref.png"), "ref-a");
        write_file(&root.join("款式A").join("参数.txt"), "\u{feff}红色连衣裙\n");
        write_file(&root.join("款式B").join("b.webp"), "product-b");
        write_file(&root.join("11失败的款式").join("failed.jpg"), "failed");

        let response = futures::executor::block_on(scan_batch_product_folder(
            root.to_string_lossy().to_string(),
        ))
        .unwrap();

        assert_eq!(response.style_count, 2);
        assert_eq!(response.image_count, 2);
        assert_eq!(response.images.len(), 2);
        assert!(response
            .images
            .iter()
            .all(|item| !item.relative_path.contains("root-ignored")
                && !item.relative_path.contains("11失败的款式")
                && !item.relative_path.contains("nested")
                && !item.relative_path.contains("参考")));

        let style_a = response
            .styles
            .iter()
            .find(|style| style.style_name == "款式A")
            .unwrap();
        assert_eq!(style_a.product_images.len(), 1);
        assert_eq!(style_a.reference_images.len(), 1);
        assert_eq!(style_a.param_text.as_deref(), Some("红色连衣裙"));
        assert!(style_a
            .param_file_path
            .as_deref()
            .unwrap()
            .ends_with("参数.txt"));

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn scan_batch_product_folder_requires_style_dirs() {
        let root = unique_temp_dir("scan-empty-root");
        fs::create_dir_all(&root).unwrap();
        write_file(&root.join("root-only.jpg"), "ignored");

        let error = futures::executor::block_on(scan_batch_product_folder(
            root.to_string_lossy().to_string(),
        ))
        .unwrap_err();

        assert!(error.contains("缺少款式文件夹"));
        fs::remove_dir_all(root).unwrap();
    }
}

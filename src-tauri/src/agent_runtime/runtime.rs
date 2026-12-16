use futures::{SinkExt, StreamExt};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::BTreeSet,
    future::Future,
    path::{Path, PathBuf},
    process::Stdio,
    sync::Arc,
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::{
    process::Child,
    sync::{mpsc, Mutex},
};
use tokio_tungstenite::{connect_async, tungstenite::Message};

#[cfg(windows)]
use super::process::{terminate_windows_job_process_tree, WindowsJobObject};
use super::{
    credential_store::load_secret_env,
    global_resources::{global_runtime_home, sync_global_resources_to_project},
    process::{
        free_loopback_port, resolve_engine, terminate_process_tree, verify_engine_capabilities,
    },
    sessions::{protect_project_sessions, remove_session},
    skills::sync_managed_skills,
    support::{canonical_project, normalize_endpoint, user_visible_path},
    turn_resources::validate_turn_resources,
    types::{AgentRuntimeStatus, AgentStartRequest},
    workspace::{chaojizhiti_dir, ensure_project_workspace, save_project_model},
};

const CHAOJIZHITI_ENGINE_VERSION: &str = "v0.97.0";
const HEALTH_START_TIMEOUT: Duration = Duration::from_secs(12);
const WEBSOCKET_START_TIMEOUT: Duration = Duration::from_secs(10);
const MODEL_CATALOG_ENV: &str = "CHAOJIZHITI_MODEL_CATALOG";
const MODEL_CATALOG_SCHEMA: &str = "chaojizhiti.model-catalog/v1";
pub(super) const MAX_MODEL_NAME_CHARS: usize = 256;
pub(super) const MAX_MODELS_PER_KIND: usize = 64;
const MAX_MODEL_CATALOG_JSON_BYTES: usize = 16 * 1024;

#[derive(Serialize)]
struct ModelCatalogCurrent<'a> {
    text: &'a str,
    image: &'a str,
    video: &'a str,
}

#[derive(Serialize)]
struct ModelCatalogModels<'a> {
    text: &'a [String],
    image: &'a [String],
    video: &'a [String],
}

#[derive(Serialize)]
struct ModelCatalog<'a> {
    schema: &'static str,
    current: ModelCatalogCurrent<'a>,
    models: ModelCatalogModels<'a>,
}

fn normalize_model_name(value: &str, label: &str) -> Result<String, String> {
    let value = value.trim();
    if value.is_empty() {
        return Ok(String::new());
    }
    if value.chars().any(char::is_control) {
        return Err(format!("{label}不能包含控制字符。"));
    }
    if value.chars().count() > MAX_MODEL_NAME_CHARS {
        return Err(format!(
            "{label}过长，最多允许 {MAX_MODEL_NAME_CHARS} 个字符。"
        ));
    }
    Ok(value.to_string())
}

fn normalize_model_list(values: Vec<String>, label: &str) -> Result<Vec<String>, String> {
    let mut normalized = Vec::new();
    let mut seen = BTreeSet::new();
    for value in values {
        let value = normalize_model_name(&value, label)?;
        if value.is_empty() || !seen.insert(value.clone()) {
            continue;
        }
        if normalized.len() == MAX_MODELS_PER_KIND {
            return Err(format!(
                "{label}数量过多，最多允许 {MAX_MODELS_PER_KIND} 个。"
            ));
        }
        normalized.push(value);
    }
    Ok(normalized)
}

fn resolve_current_model(value: &str, models: &[String]) -> String {
    let value = value.trim();
    models
        .iter()
        .find(|model| model.as_str() == value)
        .or_else(|| models.first())
        .cloned()
        .unwrap_or_default()
}

pub(super) fn model_catalog_json(request: &AgentStartRequest) -> Result<String, String> {
    let catalog = ModelCatalog {
        schema: MODEL_CATALOG_SCHEMA,
        current: ModelCatalogCurrent {
            text: &request.model,
            image: &request.image_model,
            video: &request.video_model,
        },
        models: ModelCatalogModels {
            text: &request.text_models,
            image: &request.image_models,
            video: &request.video_models,
        },
    };
    let serialized = serde_json::to_string(&catalog)
        .map_err(|error| format!("无法构建超级智体模型目录：{error}"))?;
    if serialized.len() > MAX_MODEL_CATALOG_JSON_BYTES {
        return Err(format!(
            "超级智体模型目录过大，最多允许 {MAX_MODEL_CATALOG_JSON_BYTES} 字节。"
        ));
    }
    Ok(serialized)
}

pub(super) fn normalize_start_request(
    mut request: AgentStartRequest,
) -> Result<AgentStartRequest, String> {
    let current_text_model = normalize_model_name(&request.model, "当前文字模型")?;
    let current_image_model = normalize_model_name(&request.image_model, "当前图片模型")?;
    let current_video_model = normalize_model_name(&request.video_model, "当前视频模型")?;
    request.text_models = normalize_model_list(request.text_models, "文字模型列表")?;
    request.image_models = normalize_model_list(request.image_models, "图片模型列表")?;
    request.video_models = normalize_model_list(request.video_models, "视频模型列表")?;
    request.model = resolve_current_model(&current_text_model, &request.text_models);
    request.image_model = resolve_current_model(&current_image_model, &request.image_models);
    request.video_model = resolve_current_model(&current_video_model, &request.video_models);
    model_catalog_json(&request)?;
    Ok(request)
}

#[derive(Clone, Default)]
pub struct AgentRuntimeState {
    inner: Arc<Mutex<RuntimeInner>>,
    start_gate: Arc<Mutex<()>>,
}

#[cfg(test)]
impl AgentRuntimeState {
    pub(super) fn test_inner(&self) -> &Arc<Mutex<RuntimeInner>> {
        &self.inner
    }

    pub(super) fn test_start_gate(&self) -> &Arc<Mutex<()>> {
        &self.start_gate
    }
}

#[derive(Default)]
pub(super) struct RuntimeInner {
    pub(super) child: Option<Child>,
    #[cfg(windows)]
    pub(super) windows_job: Option<WindowsJobObject>,
    pub(super) runtime_workspace: Option<PathBuf>,
    pub(super) global_kms_root: Option<PathBuf>,
    pub(super) allowed_skill_names: BTreeSet<String>,
    pub(super) writer: Option<mpsc::UnboundedSender<String>>,
    pub(super) status: AgentRuntimeStatus,
    pub(super) last_request: Option<AgentStartRequest>,
    pub(super) deleted_session_ids: BTreeSet<String>,
    pub(super) generation: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct AgentEventEnvelope {
    pub(super) project_path: String,
    pub(super) payload: Value,
}

fn stopped_status() -> AgentRuntimeStatus {
    AgentRuntimeStatus {
        state: "stopped".into(),
        engine_version: CHAOJIZHITI_ENGINE_VERSION.into(),
        ..Default::default()
    }
}

fn emit_status(app: &AppHandle, status: &AgentRuntimeStatus) {
    let payload = AgentEventEnvelope {
        project_path: status.project_path.clone().unwrap_or_default(),
        payload: json!({ "type": "runtime_status", "status": status }),
    };
    let _ = app.emit("agent://event", payload);
}

pub(super) fn start_requests_match(previous: &AgentStartRequest, next: &AgentStartRequest) -> bool {
    previous.project_path == next.project_path
        && previous.endpoint == next.endpoint
        && previous.api_key == next.api_key
        && previous.model == next.model
        && previous.image_model == next.image_model
        && previous.video_model == next.video_model
        && previous.text_models == next.text_models
        && previous.image_models == next.image_models
        && previous.video_models == next.video_models
}

pub(super) fn should_reuse_runtime(
    inner: &RuntimeInner,
    request: &AgentStartRequest,
    force_restart: bool,
) -> bool {
    !force_restart
        && inner.status.state == "running"
        && inner
            .last_request
            .as_ref()
            .is_some_and(|last| start_requests_match(last, request))
}

pub(super) async fn within_startup_deadline<T, F>(
    duration: Duration,
    future: F,
) -> Result<T, String>
where
    F: Future<Output = T>,
{
    tokio::time::timeout(duration, future)
        .await
        .map_err(|_| "超级智体启动步骤超时。".to_string())
}

async fn stop_locked(inner: &mut RuntimeInner) -> Result<(), String> {
    let mut cleanup_errors = Vec::new();
    inner.writer.take();
    let runtime_workspace = inner.runtime_workspace.clone();
    #[cfg(windows)]
    let mut windows_job = inner.windows_job.take();
    if let Some(mut child) = inner.child.take() {
        #[cfg(windows)]
        let termination_result = match windows_job.take() {
            Some(job) => terminate_windows_job_process_tree(&mut child, job).await,
            None => terminate_process_tree(&mut child).await,
        };
        #[cfg(not(windows))]
        let termination_result = terminate_process_tree(&mut child).await;
        if let Err(error) = termination_result {
            cleanup_errors.push(error);
        }
    }
    #[cfg(windows)]
    drop(windows_job);
    if let Some(workspace) = runtime_workspace.as_deref() {
        for id in std::mem::take(&mut inner.deleted_session_ids) {
            if let Err(error) = remove_session(workspace, &id) {
                cleanup_errors.push(error);
            }
        }
        if let Err(error) = protect_project_sessions(workspace) {
            cleanup_errors.push(error);
        }
    } else {
        inner.deleted_session_ids.clear();
    }
    inner.runtime_workspace = None;
    inner.global_kms_root = None;
    inner.allowed_skill_names.clear();
    inner.generation = inner.generation.wrapping_add(1);
    inner.status = stopped_status();
    if !cleanup_errors.is_empty() {
        let error = cleanup_errors.join("；");
        inner.status.state = "error".into();
        inner.status.error = Some(error.clone());
        return Err(error);
    }
    Ok(())
}

pub(super) async fn fail_locked(inner: &mut RuntimeInner, message: &str) -> AgentRuntimeStatus {
    let project_path = inner.status.project_path.clone();
    let model = inner.status.model.clone();
    let cleanup_error = stop_locked(inner).await.err();
    let message = cleanup_error
        .map(|error| format!("{message}；清理运行资源失败：{error}"))
        .unwrap_or_else(|| message.to_string());
    inner.status = AgentRuntimeStatus {
        state: "error".into(),
        project_path,
        model,
        port: None,
        error: Some(message),
        engine_version: CHAOJIZHITI_ENGINE_VERSION.into(),
    };
    inner.status.clone()
}

pub(super) async fn replace_with_starting_request_locked(
    inner: &mut RuntimeInner,
    request: &AgentStartRequest,
) -> Result<u64, String> {
    let stop_result = stop_locked(inner).await;
    inner.last_request = Some(request.clone());
    stop_result?;

    inner.generation = inner.generation.wrapping_add(1);
    inner.status = AgentRuntimeStatus {
        state: "starting".into(),
        project_path: Some(user_visible_path(Path::new(&request.project_path))),
        model: Some(request.model.clone()),
        port: None,
        error: None,
        engine_version: CHAOJIZHITI_ENGINE_VERSION.into(),
    };
    Ok(inner.generation)
}

pub(super) struct StopOutcome {
    pub(super) status: AgentRuntimeStatus,
    pub(super) error: Option<String>,
}

pub(super) async fn stop_runtime_serialized<F>(
    state: &AgentRuntimeState,
    clear_last_request: bool,
    after_stop: F,
) -> StopOutcome
where
    F: FnOnce(&AgentRuntimeStatus),
{
    let _start_guard = state.start_gate.lock().await;
    let mut inner = state.inner.lock().await;
    let error = stop_locked(&mut inner).await.err();
    if clear_last_request {
        inner.last_request = None;
    }
    let status = inner.status.clone();
    drop(inner);
    after_stop(&status);
    StopOutcome { status, error }
}

async fn fail_start_step<T>(
    app: &AppHandle,
    state: &AgentRuntimeState,
    generation: u64,
    message: String,
) -> Result<T, String> {
    let mut inner = state.inner.lock().await;
    if inner.generation != generation {
        return Err("Agent 启动已被新的项目操作替换。".into());
    }
    let status = fail_locked(&mut inner, &message).await;
    let error = status.error.clone().unwrap_or(message);
    emit_status(app, &status);
    Err(error)
}

async fn start_internal_gate_held(
    app: &AppHandle,
    state: &AgentRuntimeState,
    request: AgentStartRequest,
    force_restart: bool,
) -> Result<AgentRuntimeStatus, String> {
    let request = normalize_start_request(request)?;
    {
        let inner = state.inner.lock().await;
        if should_reuse_runtime(&inner, &request, force_restart) {
            return Ok(inner.status.clone());
        }
    }

    let (generation, starting_status) = {
        let mut inner = state.inner.lock().await;
        let generation = match replace_with_starting_request_locked(&mut inner, &request).await {
            Ok(generation) => generation,
            Err(error) => {
                let status = inner.status.clone();
                emit_status(app, &status);
                return Err(error);
            }
        };
        (generation, inner.status.clone())
    };
    emit_status(app, &starting_status);

    macro_rules! start_step {
        ($expression:expr) => {
            match $expression {
                Ok(value) => value,
                Err(error) => {
                    return fail_start_step(app, state, generation, error).await;
                }
            }
        };
    }

    let project = start_step!(canonical_project(&request.project_path));
    let app_data = start_step!(app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位超级智体项目状态目录：{error}")));
    let runtime_workspace = start_step!(ensure_project_workspace(&app_data, &project)).path;
    start_step!(protect_project_sessions(&runtime_workspace));
    let global_workspace = start_step!(sync_global_resources_to_project(app, &runtime_workspace));
    let endpoint = start_step!(normalize_endpoint(&request.endpoint));
    if request.api_key.trim().is_empty() {
        return fail_start_step(app, state, generation, "API Key 不能为空。".into()).await;
    }
    let model = start_step!(save_project_model(&runtime_workspace, &request.model));
    let engine = start_step!(resolve_engine(app));
    start_step!(verify_engine_capabilities(&engine).await);
    let port = start_step!(free_loopback_port());
    let project_text = user_visible_path(&project);
    let runtime_home = global_runtime_home(&global_workspace);
    let (managed_skills, allowed_skill_names) = start_step!(sync_managed_skills(&global_workspace));
    let runtime_root = chaojizhiti_dir(&runtime_workspace);
    let global_kms_root = chaojizhiti_dir(&global_workspace).join("state/kms");
    let secret_env = start_step!(load_secret_env(&global_workspace));
    let model_catalog = start_step!(model_catalog_json(&request));
    let client = start_step!(reqwest::Client::builder()
        .timeout(Duration::from_secs(2))
        .build()
        .map_err(|e| format!("创建 Agent 健康检查客户端失败：{e}")));
    #[cfg(windows)]
    let windows_job = start_step!(WindowsJobObject::create());

    {
        let mut inner = state.inner.lock().await;
        if inner.generation != generation {
            return Err("Agent 启动已被新的项目操作替换。".into());
        }
        inner.status.project_path = Some(project_text.clone());
        inner.status.model = Some(model.clone());
        inner.status.port = Some(port);
        inner.runtime_workspace = Some(runtime_workspace.clone());
        inner.global_kms_root = Some(global_kms_root.clone());
        inner.allowed_skill_names = allowed_skill_names;
    }
    let mut inner = state.inner.lock().await;
    if inner.generation != generation {
        return Err("Agent 启动已被新的项目操作替换。".into());
    }

    let mut command = tokio::process::Command::new(&engine);
    for (name, _) in std::env::vars_os() {
        if name
            .to_string_lossy()
            .to_ascii_uppercase()
            .starts_with("THCLAWS_")
        {
            command.env_remove(name);
        }
    }
    for (name, value) in secret_env {
        command.env(name, value);
    }
    command
        .arg("--serve")
        .arg("--no-scheduler")
        .arg("--bind")
        .arg("127.0.0.1")
        .arg("--port")
        .arg(port.to_string())
        .arg("--model")
        .arg(format!("oai/{model}"))
        .current_dir(&project)
        .env("OPENAI_COMPAT_BASE_URL", endpoint)
        .env("OPENAI_COMPAT_API_KEY", request.api_key.trim())
        .env("CHAOJIZHITI_PROJECT_ROOT", &project)
        .env("CHAOJIZHITI_RUNTIME_ROOT", &runtime_root)
        .env("CHAOJIZHITI_GLOBAL_KMS_ROOT", &global_kms_root)
        .env("CHAOJIZHITI_MANAGED_SKILLS_DIR", &managed_skills)
        .env("CHAOJIZHITI_CONFIG", runtime_root.join("settings.json"))
        .env(MODEL_CATALOG_ENV, model_catalog)
        .env("HOME", &runtime_home)
        .env("USERPROFILE", &runtime_home)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);

    #[cfg(windows)]
    {
        command.creation_flags(0x08000000);
    }
    #[cfg(unix)]
    {
        command.process_group(0);
    }

    inner.child = match command.spawn() {
        Ok(child) => Some(child),
        Err(error) => {
            let message = format!("启动超级智体失败（{}）：{error}", engine.display());
            let status = fail_locked(&mut inner, &message).await;
            let error = status.error.clone().unwrap_or(message);
            emit_status(app, &status);
            return Err(error);
        }
    };
    #[cfg(windows)]
    {
        let assignment_result = inner
            .child
            .as_ref()
            .ok_or_else(|| "超级智体进程句柄不可用。".to_string())
            .and_then(|child| windows_job.assign_child(child));
        if let Err(error) = assignment_result {
            let status = fail_locked(&mut inner, &error).await;
            let error = status.error.clone().unwrap_or(error);
            emit_status(app, &status);
            return Err(error);
        }
        inner.windows_job = Some(windows_job);
    }
    drop(inner);

    let health_url = format!("http://127.0.0.1:{port}/healthz");
    let healthy = within_startup_deadline(HEALTH_START_TIMEOUT, async {
        loop {
            if client
                .get(&health_url)
                .send()
                .await
                .map(|response| response.status().is_success())
                .unwrap_or(false)
            {
                return true;
            }
            tokio::time::sleep(Duration::from_millis(125)).await;
        }
    })
    .await
    .unwrap_or(false);
    if !healthy {
        let mut inner = state.inner.lock().await;
        if inner.generation != generation {
            return Err("Agent 启动已被新的项目操作替换。".into());
        }
        let status = fail_locked(&mut inner, "超级智体启动超时。").await;
        emit_status(app, &status);
        return Err("超级智体启动超时，请检查运行引擎是否可执行。".into());
    }

    {
        let inner = state.inner.lock().await;
        if inner.generation != generation {
            return Err("Agent 启动已被新的项目操作替换。".into());
        }
    }

    let ws_url = format!("ws://127.0.0.1:{port}/ws");
    let (socket, _) =
        match within_startup_deadline(WEBSOCKET_START_TIMEOUT, connect_async(&ws_url)).await {
            Ok(Ok(connection)) => connection,
            outcome => {
                let message = match outcome {
                    Ok(Err(error)) => format!("连接超级智体失败：{error}"),
                    Err(_) => "连接超级智体 WebSocket 超时。".to_string(),
                    Ok(Ok(_)) => unreachable!(),
                };
                let mut inner = state.inner.lock().await;
                if inner.generation != generation {
                    return Err("Agent 启动已被新的项目操作替换。".into());
                }
                let status = fail_locked(&mut inner, &message).await;
                let error = status.error.clone().unwrap_or(message);
                emit_status(app, &status);
                return Err(error);
            }
        };
    let (mut sink, mut stream) = socket.split();
    let (writer_tx, mut writer_rx) = mpsc::unbounded_channel::<String>();
    let writer_task = tauri::async_runtime::spawn(async move {
        while let Some(text) = writer_rx.recv().await {
            if sink.send(Message::Text(text.into())).await.is_err() {
                break;
            }
        }
        let _ = sink.close().await;
    });

    let app_for_reader = app.clone();
    let state_for_reader = state.clone();
    let project_for_reader = project_text.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(frame) = stream.next().await {
            match frame {
                Ok(Message::Text(text)) => {
                    if let Ok(payload) = serde_json::from_str::<Value>(text.as_str()) {
                        let envelope = AgentEventEnvelope {
                            project_path: project_for_reader.clone(),
                            payload,
                        };
                        let _ = app_for_reader.emit("agent://event", envelope);
                    }
                }
                Ok(Message::Close(_)) | Err(_) => break,
                _ => {}
            }
        }
        writer_task.abort();
        let _start_guard = state_for_reader.start_gate.lock().await;
        let mut inner = state_for_reader.inner.lock().await;
        if inner.generation == generation && inner.status.state != "stopped" {
            let status = fail_locked(&mut inner, "超级智体连接已断开。").await;
            emit_status(&app_for_reader, &status);
        }
    });

    let mut inner = state.inner.lock().await;
    if inner.generation != generation {
        return Err("Agent 启动已被新的项目操作替换。".into());
    }
    inner.writer = Some(writer_tx.clone());
    drop(inner);
    if writer_tx
        .send(json!({"type":"frontend_ready"}).to_string())
        .is_err()
    {
        return fail_start_step(
            app,
            state,
            generation,
            "超级智体 WebSocket 写入通道已关闭。".into(),
        )
        .await;
    }
    if writer_tx
        .send(json!({"type":"sessions_request"}).to_string())
        .is_err()
    {
        return fail_start_step(
            app,
            state,
            generation,
            "超级智体 WebSocket 写入通道已关闭。".into(),
        )
        .await;
    }
    let mut inner = state.inner.lock().await;
    if inner.generation != generation {
        return Err("Agent 启动已被新的项目操作替换。".into());
    }
    inner.status.state = "running".into();
    inner.status.error = None;
    let status = inner.status.clone();
    drop(inner);
    emit_status(app, &status);
    Ok(status)
}

async fn start_internal(
    app: &AppHandle,
    state: &AgentRuntimeState,
    request: AgentStartRequest,
    force_restart: bool,
) -> Result<AgentRuntimeStatus, String> {
    let _start_guard = state.start_gate.lock().await;
    start_internal_gate_held(app, state, request, force_restart).await
}

async fn restart_internal(
    app: &AppHandle,
    state: &AgentRuntimeState,
) -> Result<AgentRuntimeStatus, String> {
    let _start_guard = state.start_gate.lock().await;
    let request = {
        let inner = state.inner.lock().await;
        inner
            .last_request
            .clone()
            .ok_or_else(|| "当前没有可重启的 Agent 项目。".to_string())?
    };
    start_internal_gate_held(app, state, request, true).await
}

pub async fn shutdown_runtime(app: &AppHandle) {
    if let Some(state) = app.try_state::<AgentRuntimeState>() {
        let _ = stop_runtime_serialized(&state, true, |_| {}).await;
    }
}

pub async fn runtime_start(
    app: AppHandle,
    state: State<'_, AgentRuntimeState>,
    request: AgentStartRequest,
) -> Result<AgentRuntimeStatus, String> {
    start_internal(&app, &state, request, false).await
}

pub async fn runtime_stop(
    app: AppHandle,
    state: State<'_, AgentRuntimeState>,
) -> Result<AgentRuntimeStatus, String> {
    let outcome = stop_runtime_serialized(&state, false, |status| emit_status(&app, status)).await;
    if let Some(error) = outcome.error {
        return Err(error);
    }
    Ok(outcome.status)
}

pub async fn runtime_restart(
    app: AppHandle,
    state: State<'_, AgentRuntimeState>,
) -> Result<AgentRuntimeStatus, String> {
    restart_internal(&app, &state).await
}

pub async fn runtime_status(
    _app: AppHandle,
    state: State<'_, AgentRuntimeState>,
) -> Result<AgentRuntimeStatus, String> {
    let inner = state.inner.lock().await;
    Ok(if inner.status.engine_version.is_empty() {
        stopped_status()
    } else {
        inner.status.clone()
    })
}

pub async fn ipc_send(
    _app: AppHandle,
    state: State<'_, AgentRuntimeState>,
    message: Value,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    validate_turn_resources(
        &message,
        inner.global_kms_root.as_deref(),
        Some(&inner.allowed_skill_names),
    )?;
    if inner.status.state != "running" {
        return Err("Agent 尚未运行。".into());
    }
    let writer = inner
        .writer
        .as_ref()
        .ok_or_else(|| "Agent WebSocket 尚未连接。".to_string())?;
    let delete_session_id = (message.get("type").and_then(Value::as_str) == Some("session_delete"))
        .then(|| {
            message
                .get("id")
                .and_then(Value::as_str)
                .map(str::to_string)
        })
        .flatten();
    writer
        .send(message.to_string())
        .map_err(|_| "Agent WebSocket 已关闭。".to_string())?;
    if let Some(id) = delete_session_id {
        let runtime_workspace = inner
            .runtime_workspace
            .clone()
            .ok_or_else(|| "超级智体项目状态目录不可用。".to_string())?;
        inner.deleted_session_ids.insert(id.clone());
        remove_session(&runtime_workspace, &id)?;
    }
    Ok(())
}

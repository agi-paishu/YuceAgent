use serde_json::json;

use super::TestProject;

use super::super::{
    runtime::{
        fail_locked, model_catalog_json, normalize_start_request,
        replace_with_starting_request_locked, should_reuse_runtime, start_requests_match,
        stop_runtime_serialized, within_startup_deadline, AgentEventEnvelope, AgentRuntimeState,
        RuntimeInner, MAX_MODELS_PER_KIND, MAX_MODEL_NAME_CHARS,
    },
    support::normalize_endpoint,
    turn_resources::validate_turn_resources,
    types::{AgentRuntimeStatus, AgentStartRequest},
};

#[test]
fn endpoint_normalization_preserves_openai_v1_base() {
    assert_eq!(
        normalize_endpoint("https://example.test/v1/chat/completions/").unwrap(),
        "https://example.test/v1"
    );
    assert_eq!(
        normalize_endpoint("https://example.test/chat/completions").unwrap(),
        "https://example.test"
    );
}

#[test]
fn endpoint_normalization_adds_chaojizhiti_openai_v1_base() {
    assert_eq!(
        normalize_endpoint("https://guangheapi.chaojizhiti.com").unwrap(),
        "https://guangheapi.chaojizhiti.com/v1"
    );
    assert_eq!(
        normalize_endpoint("https://guangheapi.chaojizhiti.com/v1/chat/completions").unwrap(),
        "https://guangheapi.chaojizhiti.com/v1"
    );
}

#[test]
fn startup_deadline_cancels_a_hanging_step() {
    tauri::async_runtime::block_on(async {
        let result = within_startup_deadline(
            std::time::Duration::from_millis(20),
            std::future::pending::<()>(),
        )
        .await;
        assert_eq!(result.unwrap_err(), "超级智体启动步骤超时。");
    });
}

fn start_request() -> AgentStartRequest {
    AgentStartRequest {
        project_path: "project-a".into(),
        endpoint: "https://example.test/v1".into(),
        api_key: "test-secret-a".into(),
        model: "test-model-a".into(),
        image_model: "test-image-model-a".into(),
        video_model: "test-video-model-a".into(),
        text_models: vec!["test-model-a".into(), "test-model-b".into()],
        image_models: vec!["test-image-model-a".into()],
        video_models: vec!["test-video-model-a".into()],
    }
}

#[test]
fn start_request_matching_checks_every_runtime_identity_field() {
    let previous = start_request();
    assert!(start_requests_match(&previous, &start_request()));

    let mut changed = start_request();
    changed.project_path = "project-b".into();
    assert!(!start_requests_match(&previous, &changed));

    let mut changed = start_request();
    changed.endpoint = "https://other.example.test/v1".into();
    assert!(!start_requests_match(&previous, &changed));

    let mut changed = start_request();
    changed.api_key = "test-secret-b".into();
    assert!(!start_requests_match(&previous, &changed));

    let mut changed = start_request();
    changed.model = "test-model-b".into();
    assert!(!start_requests_match(&previous, &changed));

    let mut changed = start_request();
    changed.image_model = "test-image-model-b".into();
    assert!(!start_requests_match(&previous, &changed));

    let mut changed = start_request();
    changed.video_model = "test-video-model-b".into();
    assert!(!start_requests_match(&previous, &changed));

    let mut changed = start_request();
    changed.text_models.push("test-model-c".into());
    assert!(!start_requests_match(&previous, &changed));

    let mut changed = start_request();
    changed.image_models.push("test-image-model-b".into());
    assert!(!start_requests_match(&previous, &changed));

    let mut changed = start_request();
    changed.video_models.push("test-video-model-b".into());
    assert!(!start_requests_match(&previous, &changed));
}

#[test]
fn start_request_model_catalog_is_normalized_and_deduplicated() {
    let mut request = start_request();
    request.model = "  test-model-a  ".into();
    request.image_model = " test-image-model-a ".into();
    request.video_model = " test-video-model-a ".into();
    request.text_models = vec![
        " test-model-a ".into(),
        "".into(),
        "test-model-a".into(),
        "test-model-b".into(),
    ];
    request.image_models = vec!["test-image-model-a".into(), " test-image-model-a ".into()];
    request.video_models = vec![" ".into(), "test-video-model-a".into()];

    let normalized = normalize_start_request(request).unwrap();

    assert_eq!(normalized.model, "test-model-a");
    assert_eq!(normalized.image_model, "test-image-model-a");
    assert_eq!(normalized.video_model, "test-video-model-a");
    assert_eq!(normalized.text_models, ["test-model-a", "test-model-b"]);
    assert_eq!(normalized.image_models, ["test-image-model-a"]);
    assert_eq!(normalized.video_models, ["test-video-model-a"]);
}

#[test]
fn stale_current_models_fall_back_to_the_catalog_and_empty_catalogs_clear_them() {
    let mut stale = start_request();
    stale.model = "stale-text-model".into();
    stale.image_model = "stale-image-model".into();
    stale.video_model = "stale-video-model".into();

    let normalized = normalize_start_request(stale).unwrap();

    assert_eq!(normalized.model, "test-model-a");
    assert_eq!(normalized.image_model, "test-image-model-a");
    assert_eq!(normalized.video_model, "test-video-model-a");

    let mut empty = start_request();
    empty.text_models.clear();
    empty.image_models.clear();
    empty.video_models.clear();

    let normalized = normalize_start_request(empty).unwrap();

    assert!(normalized.model.is_empty());
    assert!(normalized.image_model.is_empty());
    assert!(normalized.video_model.is_empty());
}

#[test]
fn model_catalog_json_contains_only_non_secret_model_metadata() {
    let request = normalize_start_request(start_request()).unwrap();
    let serialized = model_catalog_json(&request).unwrap();
    let catalog: serde_json::Value = serde_json::from_str(&serialized).unwrap();

    assert_eq!(catalog["schema"], "chaojizhiti.model-catalog/v1");
    assert_eq!(catalog["current"]["text"], "test-model-a");
    assert_eq!(catalog["current"]["image"], "test-image-model-a");
    assert_eq!(catalog["current"]["video"], "test-video-model-a");
    assert_eq!(catalog["models"]["text"][1], "test-model-b");
    assert!(!serialized.contains("test-secret-a"));
    assert!(!serialized.contains("example.test"));
}

#[test]
fn model_catalog_rejects_oversized_names_and_lists() {
    let mut invalid_current = start_request();
    invalid_current.video_model = "bad\0model".into();
    assert!(normalize_start_request(invalid_current)
        .err()
        .unwrap()
        .contains("当前视频模型不能包含控制字符"));

    let mut oversized_current = start_request();
    oversized_current.image_model = "x".repeat(MAX_MODEL_NAME_CHARS + 1);
    assert!(normalize_start_request(oversized_current)
        .err()
        .unwrap()
        .contains("当前图片模型过长"));

    let mut oversized_name = start_request();
    oversized_name.image_models = vec!["x".repeat(MAX_MODEL_NAME_CHARS + 1)];
    assert!(normalize_start_request(oversized_name)
        .err()
        .unwrap()
        .contains("图片模型列表过长"));

    let mut oversized_list = start_request();
    oversized_list.text_models = (0..=MAX_MODELS_PER_KIND)
        .map(|index| format!("test-model-{index}"))
        .collect();
    assert!(normalize_start_request(oversized_list)
        .err()
        .unwrap()
        .contains("文字模型列表数量过多"));

    let mut oversized_catalog = start_request();
    oversized_catalog.text_models = (0..MAX_MODELS_PER_KIND)
        .map(|index| format!("{index}-{}", "界".repeat(MAX_MODEL_NAME_CHARS - 4)))
        .collect();
    assert!(normalize_start_request(oversized_catalog)
        .err()
        .unwrap()
        .contains("模型目录过大"));
}

#[test]
fn forced_restart_bypasses_reuse_and_prepares_a_new_generation() {
    let request = start_request();
    let mut inner = RuntimeInner {
        status: AgentRuntimeStatus {
            state: "running".into(),
            project_path: Some(request.project_path.clone()),
            model: Some(request.model.clone()),
            port: Some(12345),
            error: None,
            engine_version: "v0.97.0".into(),
        },
        last_request: Some(request.clone()),
        generation: 11,
        ..Default::default()
    };

    assert!(should_reuse_runtime(&inner, &request, false));
    assert!(!should_reuse_runtime(&inner, &request, true));

    let next_generation =
        tauri::async_runtime::block_on(replace_with_starting_request_locked(&mut inner, &request))
            .unwrap();

    assert_eq!(next_generation, 13);
    assert_eq!(inner.generation, 13);
    assert_eq!(inner.status.state, "starting");
    assert_eq!(inner.status.port, None);
    assert_eq!(
        inner
            .last_request
            .as_ref()
            .map(|value| value.api_key.as_str()),
        Some("test-secret-a")
    );
    assert!(!serde_json::to_string(&inner.status)
        .unwrap()
        .contains("test-secret-a"));

    let failure = tauri::async_runtime::block_on(fail_locked(&mut inner, "test preflight failure"));
    assert_eq!(failure.state, "error");
    assert_eq!(failure.error.as_deref(), Some("test preflight failure"));
    assert_eq!(
        inner
            .last_request
            .as_ref()
            .map(|value| value.model.as_str()),
        Some("test-model-a")
    );
    assert!(!serde_json::to_string(&failure)
        .unwrap()
        .contains("test-secret-a"));
}

#[test]
fn serialized_stop_waits_for_inflight_start_and_wins_the_interleaving() {
    tauri::async_runtime::block_on(async {
        let state = AgentRuntimeState::default();
        let gate_for_start = state.test_start_gate().clone();
        let inner_for_start = state.test_inner().clone();
        let (start_entered_tx, start_entered_rx) = tokio::sync::oneshot::channel();
        let (finish_start_tx, finish_start_rx) = tokio::sync::oneshot::channel();

        let startup = tauri::async_runtime::spawn(async move {
            let _start_guard = gate_for_start.lock().await;
            {
                let mut inner = inner_for_start.lock().await;
                inner.generation = 40;
                inner.status = AgentRuntimeStatus {
                    state: "starting".into(),
                    project_path: Some("test-project".into()),
                    model: Some("test-model".into()),
                    port: Some(12345),
                    error: None,
                    engine_version: "v0.97.0".into(),
                };
                inner.last_request = Some(start_request());
            }
            start_entered_tx.send(()).unwrap();
            finish_start_rx.await.unwrap();
            inner_for_start.lock().await.status.state = "running".into();
        });
        start_entered_rx.await.unwrap();

        let state_for_stop = state.clone();
        let (stop_called_tx, stop_called_rx) = tokio::sync::oneshot::channel();
        let mut stopper = tauri::async_runtime::spawn(async move {
            stop_called_tx.send(()).unwrap();
            stop_runtime_serialized(&state_for_stop, false, |_| {}).await
        });
        stop_called_rx.await.unwrap();
        assert!(
            tokio::time::timeout(std::time::Duration::from_millis(25), &mut stopper)
                .await
                .is_err()
        );

        assert_eq!(state.test_inner().lock().await.status.state, "starting");
        finish_start_tx.send(()).unwrap();
        startup.await.unwrap();

        let outcome = stopper.await.unwrap();
        assert!(outcome.error.is_none());
        assert_eq!(outcome.status.state, "stopped");
        let inner = state.test_inner().lock().await;
        assert_eq!(inner.status.state, "stopped");
        assert_eq!(inner.generation, 41);
        assert!(inner.last_request.is_some());
    });
}

#[test]
fn serialized_shutdown_stop_clears_the_restart_request() {
    tauri::async_runtime::block_on(async {
        let state = AgentRuntimeState::default();
        {
            let mut inner = state.test_inner().lock().await;
            inner.status.state = "running".into();
            inner.status.engine_version = "v0.97.0".into();
            inner.last_request = Some(start_request());
        }

        let outcome = stop_runtime_serialized(&state, true, |_| {}).await;

        assert!(outcome.error.is_none());
        assert_eq!(outcome.status.state, "stopped");
        assert!(state.test_inner().lock().await.last_request.is_none());
    });
}

#[test]
fn agent_event_envelope_keeps_agent_event_name_and_camel_case_payload_contract() {
    let envelope = AgentEventEnvelope {
        project_path: "test-project".into(),
        payload: json!({
            "type": "runtime_status",
            "status": {"state": "running"}
        }),
    };

    let serialized = serde_json::to_value(envelope).unwrap();

    assert_eq!(serialized["projectPath"], "test-project");
    assert_eq!(serialized["payload"]["type"], "runtime_status");
    assert_eq!(serialized["payload"]["status"]["state"], "running");
    assert!(serialized.get("project_path").is_none());
    assert!(include_str!("../runtime.rs").contains("app.emit(\"agent://event\""));
}

#[test]
fn turn_resources_accept_enabled_skills_and_safe_kms_names() {
    let directory = TestProject::new();
    let kms_root = directory.0.join("kms");
    std::fs::create_dir_all(kms_root.join("产品资料")).unwrap();
    let allowed_skills = std::collections::BTreeSet::from([
        "extract-and-save".to_string(),
        "gui-shell".to_string(),
        "user-installed".to_string(),
    ]);
    let valid = json!({
        "type": "shell_input",
        "text": "test",
        "turnResources": {
            "schema": "chaojizhiti.turn-resources/v1",
            "skills": ["extract-and-save", "user-installed"],
            "knowledgeBases": ["产品资料"]
        }
    });
    validate_turn_resources(&valid, Some(&kms_root), Some(&allowed_skills)).unwrap();

    let unknown_skill = json!({
        "type": "shell_input",
        "turnResources": {
            "schema": "chaojizhiti.turn-resources/v1",
            "skills": ["disabled-skill"],
            "knowledgeBases": []
        }
    });
    assert!(
        validate_turn_resources(&unknown_skill, None, Some(&allowed_skills))
            .unwrap_err()
            .contains("未启用或不可用")
    );

    let traversal = json!({
        "type": "shell_input",
        "turnResources": {
            "schema": "chaojizhiti.turn-resources/v1",
            "skills": [],
            "knowledgeBases": ["../secret"]
        }
    });
    assert!(validate_turn_resources(&traversal, Some(&kms_root), Some(&allowed_skills)).is_err());

    let wrong_message = json!({
        "type": "sessions_request",
        "turnResources": {
            "schema": "chaojizhiti.turn-resources/v1",
            "skills": ["gui-shell"],
            "knowledgeBases": []
        }
    });
    assert!(validate_turn_resources(&wrong_message, None, Some(&allowed_skills)).is_err());

    let unknown_field = json!({
        "type": "shell_input",
        "turnResources": {
            "schema": "chaojizhiti.turn-resources/v1",
            "skills": ["gui-shell"],
            "knowledgeBases": [],
            "path": "C:/outside"
        }
    });
    assert!(validate_turn_resources(&unknown_field, None, Some(&allowed_skills)).is_err());

    let command = json!({
        "type": "shell_input",
        "text": "/help",
        "turnResources": {
            "schema": "chaojizhiti.turn-resources/v1",
            "skills": ["gui-shell"],
            "knowledgeBases": []
        }
    });
    assert!(
        validate_turn_resources(&command, None, Some(&allowed_skills))
            .unwrap_err()
            .contains("不能与斜杠命令")
    );

    let missing_kms = json!({
        "type": "shell_input",
        "text": "test",
        "turnResources": {
            "schema": "chaojizhiti.turn-resources/v1",
            "skills": [],
            "knowledgeBases": ["不存在"]
        }
    });
    assert!(
        validate_turn_resources(&missing_kms, Some(&kms_root), Some(&allowed_skills))
            .unwrap_err()
            .contains("所选知识库不存在")
    );

    std::fs::write(kms_root.join("文件知识库"), b"not a directory").unwrap();
    let file_kms = json!({
        "type": "shell_input",
        "text": "test",
        "turnResources": {
            "schema": "chaojizhiti.turn-resources/v1",
            "skills": [],
            "knowledgeBases": ["文件知识库"]
        }
    });
    assert!(
        validate_turn_resources(&file_kms, Some(&kms_root), Some(&allowed_skills))
            .unwrap_err()
            .contains("不是安全目录")
    );
}

#[test]
fn fail_locked_sets_error_and_advances_generation() {
    let mut inner = RuntimeInner {
        status: AgentRuntimeStatus {
            state: "starting".into(),
            project_path: Some("test-project".into()),
            model: Some("test-model".into()),
            port: Some(12345),
            error: None,
            engine_version: "v0.97.0".into(),
        },
        generation: 41,
        ..Default::default()
    };

    let status = tauri::async_runtime::block_on(fail_locked(&mut inner, "test startup failure"));

    assert_eq!(status.state, "error");
    assert_eq!(status.error.as_deref(), Some("test startup failure"));
    assert_eq!(status.model.as_deref(), Some("test-model"));
    assert_eq!(status.port, None);
    assert_eq!(inner.generation, 42);
}

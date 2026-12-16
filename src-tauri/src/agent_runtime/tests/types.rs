use serde::Serialize;
use serde_json::json;

use super::super::types::{
    AgentPromptVariablesInfo, AgentRuntimeStatus, AgentSecretRequest, AgentSkillSummary,
    AgentStartRequest,
};

macro_rules! assert_not_impl_any {
    ($type:ty: $($trait:path),+ $(,)?) => {
        const _: fn() = || {
            trait AmbiguousIfImpl<A> {
                fn some_item() {}
            }

            impl<T: ?Sized> AmbiguousIfImpl<()> for T {}

            $({
                #[allow(dead_code)]
                struct Invalid;
                impl<T: ?Sized + $trait> AmbiguousIfImpl<Invalid> for T {}
            })+

            let _ = <$type as AmbiguousIfImpl<_>>::some_item;
        };
    };
}

assert_not_impl_any!(AgentStartRequest: Serialize, std::fmt::Debug);
assert_not_impl_any!(AgentSecretRequest: Serialize, std::fmt::Debug);

#[test]
fn request_and_response_dtos_keep_camel_case_contracts() {
    let start: AgentStartRequest = serde_json::from_value(json!({
        "projectPath": "project",
        "endpoint": "https://example.test/v1",
        "apiKey": "test-secret",
        "model": "test-text-model",
        "imageModel": "test-image-model",
        "videoModel": "test-video-model",
        "textModels": ["test-text-model", "test-text-model-2"],
        "imageModels": ["test-image-model"],
        "videoModels": ["test-video-model"]
    }))
    .unwrap();
    assert_eq!(start.project_path, "project");
    assert_eq!(start.api_key, "test-secret");
    assert_eq!(start.model, "test-text-model");
    assert_eq!(start.image_model, "test-image-model");
    assert_eq!(start.video_model, "test-video-model");
    assert_eq!(start.text_models, ["test-text-model", "test-text-model-2"]);
    assert_eq!(start.image_models, ["test-image-model"]);
    assert_eq!(start.video_models, ["test-video-model"]);
    assert!(serde_json::from_value::<AgentStartRequest>(json!({
        "project_path": "project",
        "endpoint": "https://example.test/v1",
        "api_key": "test-secret",
        "model": "test-text-model",
        "image_model": "test-image-model",
        "video_model": "test-video-model",
        "text_models": ["test-text-model"],
        "image_models": ["test-image-model"],
        "video_models": ["test-video-model"]
    }))
    .is_err());

    let secret: AgentSecretRequest = serde_json::from_value(json!({
        "projectPath": "project",
        "envName": "TEST_TOKEN",
        "value": "test-secret"
    }))
    .unwrap();
    assert_eq!(secret.project_path, "project");
    assert_eq!(secret.env_name, "TEST_TOKEN");

    let status = AgentRuntimeStatus {
        state: "running".into(),
        project_path: Some("project".into()),
        model: Some("test-model".into()),
        port: Some(12345),
        error: None,
        engine_version: "v0.97.0".into(),
    };
    let status_json = serde_json::to_value(status).unwrap();
    assert_eq!(status_json["projectPath"], "project");
    assert_eq!(status_json["engineVersion"], "v0.97.0");
    assert!(status_json.get("project_path").is_none());

    let variables = AgentPromptVariablesInfo {
        assistant_name: "测试助手".into(),
        user_name: "测试用户".into(),
        path: "variables.json".into(),
    };
    let variables_json = serde_json::to_value(variables).unwrap();
    assert_eq!(variables_json["assistantName"], "测试助手");
    assert_eq!(variables_json["userName"], "测试用户");

    let skill = AgentSkillSummary {
        name: "installed-skill".into(),
        enabled: true,
        content: "---\nname: installed-skill\n---\n".into(),
        path: "skills/installed-skill/SKILL.md".into(),
        source: "custom".into(),
        editable: true,
        valid: true,
        error: None,
    };
    let skill_json = serde_json::to_value(skill).unwrap();
    assert_eq!(skill_json["name"], "installed-skill");
    assert_eq!(skill_json["enabled"], true);
    assert_eq!(skill_json["path"], "skills/installed-skill/SKILL.md");
    assert_eq!(skill_json["source"], "custom");
    assert_eq!(skill_json["editable"], true);
    assert_eq!(skill_json["valid"], true);
    assert_eq!(skill_json.as_object().unwrap().len(), 8);
}

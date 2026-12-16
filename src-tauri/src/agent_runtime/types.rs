use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentRuntimeStatus {
    pub state: String,
    pub project_path: Option<String>,
    pub model: Option<String>,
    pub port: Option<u16>,
    pub error: Option<String>,
    pub engine_version: String,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentStartRequest {
    pub project_path: String,
    pub endpoint: String,
    pub api_key: String,
    pub model: String,
    pub image_model: String,
    pub video_model: String,
    pub text_models: Vec<String>,
    pub image_models: Vec<String>,
    pub video_models: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentProjectOpenRequest {
    pub project_path: String,
    pub default_model: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentProjectModelRequest {
    pub project_path: String,
    pub model: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentProjectRequest {
    pub project_path: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSessionRequest {
    pub project_path: String,
    pub id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentProjectInfo {
    pub project_path: String,
    pub model: String,
    pub initialized: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentStageAttachmentRequest {
    pub project_path: String,
    pub name: String,
    pub data_base64: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentStagedAttachment {
    pub name: String,
    pub relative_path: String,
    pub bytes: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSessionSummary {
    pub id: String,
    pub model: String,
    pub messages: usize,
    pub title: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentHistoryMessage {
    pub role: String,
    pub content: String,
    pub tool_name: Option<String>,
    pub tool_done: Option<bool>,
    pub tool_input: Option<Value>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSessionHistory {
    pub id: String,
    pub messages: Vec<AgentHistoryMessage>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentMcpSaveRequest {
    pub project_path: String,
    pub config: Value,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentMcpTestRequest {
    pub project_path: String,
    pub name: String,
    pub server: Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentMcpTestResult {
    pub ok: bool,
    pub message: String,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSecretRequest {
    pub project_path: String,
    pub env_name: String,
    pub value: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSecretRemoveRequest {
    pub project_path: String,
    pub env_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSkillSummary {
    pub name: String,
    pub enabled: bool,
    pub content: String,
    pub path: String,
    pub source: String,
    pub editable: bool,
    pub valid: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSkillSaveRequest {
    pub project_path: String,
    pub name: String,
    pub content: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSkillRemoveRequest {
    pub project_path: String,
    pub name: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSkillImportRequest {
    pub project_path: String,
    pub source_path: String,
    pub name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSkillImportResult {
    pub skills: Vec<AgentSkillSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentKmsSummary {
    pub name: String,
    pub active: bool,
    pub pages: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentKmsPageRequest {
    pub project_path: String,
    pub knowledge_base: String,
    pub page: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentKmsWriteRequest {
    pub project_path: String,
    pub knowledge_base: String,
    pub page: String,
    pub content: String,
    pub active: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentKmsRemoveRequest {
    pub project_path: String,
    pub knowledge_base: String,
    pub page: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentKmsImportRequest {
    pub project_path: String,
    pub knowledge_base: String,
    pub source_path: String,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentPromptInfo {
    pub name: String,
    pub label: String,
    pub description: String,
    pub category: String,
    pub content: String,
    pub rendered_content: String,
    pub default_content: String,
    pub unresolved_variables: Vec<String>,
    pub uses_builtin: bool,
    pub path: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentPromptVariablesInfo {
    pub assistant_name: String,
    pub user_name: String,
    pub path: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentPromptVariablesSaveRequest {
    pub project_path: String,
    pub assistant_name: String,
    pub user_name: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentPromptSaveRequest {
    pub project_path: String,
    pub name: String,
    pub content: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentPromptRequest {
    pub project_path: String,
    pub name: String,
}

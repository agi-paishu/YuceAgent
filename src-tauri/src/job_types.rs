use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageBatchRequest {
    pub batch_id: Option<String>,
    pub endpoint: String,
    pub api_key: String,
    pub image_model: String,
    pub generation_mode: String,
    pub prompts: Vec<String>,
    pub output_count: Option<usize>,
    pub product_images: Vec<String>,
    pub reference_images: Vec<String>,
    pub product_image_paths: Vec<String>,
    pub reference_image_paths: Vec<String>,
    pub aspect_ratio: String,
    pub resolution: String,
    pub image_quality: String,
    pub image_output_format: String,
    pub label_mode: String,
    pub output_dir: Option<String>,
    pub prefix: Option<String>,
    pub concurrency: Option<usize>,
    pub request_interval_ms: Option<u64>,
    pub style_tasks: Option<Vec<ImageBatchStyleTask>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageBatchStyleTask {
    pub style_name: String,
    pub prompts: Vec<String>,
    pub product_images: Option<Vec<String>>,
    pub reference_images: Option<Vec<String>>,
    pub product_image_paths: Vec<String>,
    pub reference_image_paths: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextGenerationRequest {
    pub request_id: String,
    pub endpoint: String,
    pub api_key: String,
    pub text_model: String,
    pub prompt: String,
    pub product_images: Vec<String>,
    pub reference_images: Vec<String>,
    pub product_image_paths: Vec<String>,
    pub reference_image_paths: Vec<String>,
    pub max_tokens: Option<usize>,
    pub temperature: Option<f32>,
    pub top_p: Option<f32>,
    pub presence_penalty: Option<f32>,
    pub frequency_penalty: Option<f32>,
    pub timeout_ms: Option<u64>,
    pub retry_count: Option<usize>,
    pub stream: Option<bool>,
    pub thinking_enabled: Option<bool>,
    pub thinking_budget: Option<usize>,
    pub seed: Option<i64>,
    pub label_mode: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptGlobalParams {
    pub aspect_ratio: Option<String>,
    pub resolution: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct SkillVariablePayload {
    pub key: String,
    pub label: String,
    pub description: Option<String>,
    pub r#type: String,
    pub required: Option<bool>,
    pub placeholder: Option<String>,
    pub default: Option<serde_json::Value>,
    pub options: Option<Vec<String>>,
    pub count_driven: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct SkillPromptsPayload {
    pub system: String,
    pub enhance: String,
    pub negative: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionPromptOverridePayload {
    pub golden_template: Option<String>,
    pub enhance: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetailStylePromptPayload {
    pub name: String,
    pub prompt: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct SkillPayload {
    pub id: String,
    pub name: String,
    pub version: String,
    pub author: String,
    pub icon: String,
    pub category: String,
    pub description: String,
    pub builtin: Option<bool>,
    pub prompts: SkillPromptsPayload,
    pub variables: Vec<SkillVariablePayload>,
    pub section_prompt_overrides: Option<HashMap<String, SectionPromptOverridePayload>>,
    pub detail_style_prompts: Option<Vec<DetailStylePromptPayload>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptComposeRequest {
    pub mode: String,
    pub user_input: String,
    pub skill: Option<SkillPayload>,
    pub variables: HashMap<String, String>,
    pub global_params: Option<PromptGlobalParams>,
    pub selected_section: Option<String>,
    pub product_image_count: Option<usize>,
    pub reference_image_count: Option<usize>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptComposeResponse {
    pub prompt: String,
    pub post_enhance: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedUploadFile {
    pub name: String,
    #[serde(default)]
    pub bytes: Vec<u8>,
    #[serde(default)]
    pub source_path: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageUploadRequest {
    pub request_id: String,
    pub group: String,
    pub files: Vec<StagedUploadFile>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportGeneratedImageRequest {
    pub request_id: String,
    pub group: String,
    pub source_path: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavePreviewImageRequest {
    pub request_id: String,
    pub output_dir: Option<String>,
    pub name: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextGenerationResponse {
    pub request_id: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextStreamEvent {
    pub request_id: String,
    pub delta: String,
    pub done: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextDebugEvent {
    pub request_id: String,
    pub line: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedUploadItem {
    pub index: usize,
    pub original_name: String,
    pub file_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StageUploadResponse {
    pub request_id: String,
    pub group: String,
    pub directory: String,
    pub files: Vec<StagedUploadItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrepareBatchImagesRequest {
    pub request_id: String,
    pub image_paths: Vec<String>,
    pub cache_max_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedBatchImageItem {
    pub source_path: String,
    pub prepared_path: String,
    pub source_bytes: usize,
    pub prepared_bytes: usize,
    pub cache_hit: bool,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrepareBatchImagesResponse {
    pub request_id: String,
    pub items: Vec<PreparedBatchImageItem>,
    pub removed_cache_files: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSmartTemplateReferenceAssetRequest {
    pub scheme_id: String,
    pub item_id: String,
    pub kind: String,
    pub file_name: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSmartTemplateReferenceAssetResponse {
    pub scheme_id: String,
    pub item_id: String,
    pub kind: String,
    pub file_path: String,
    pub file_name: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteSmartTemplateReferenceAssetsRequest {
    pub scheme_id: String,
    pub item_id: Option<String>,
    pub kind: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopySmartTemplateReferenceSchemeAssetsRequest {
    pub from_scheme_id: String,
    pub to_scheme_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartTemplateReferenceAssetCopy {
    pub from_path: String,
    pub to_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopySmartTemplateReferenceSchemeAssetsResponse {
    pub copied: Vec<SmartTemplateReferenceAssetCopy>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupSmartTemplateReferenceAssetsRequest {
    pub active_file_paths: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckLocalFilesExistRequest {
    pub paths: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFileExistence {
    pub path: String,
    pub exists: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchFolderImageItem {
    pub style_name: String,
    pub file_name: String,
    pub file_path: String,
    pub relative_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchStyleFolderItem {
    pub style_name: String,
    pub folder_path: String,
    pub product_images: Vec<BatchFolderImageItem>,
    pub reference_images: Vec<BatchFolderImageItem>,
    pub param_text: Option<String>,
    pub param_file_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanBatchProductFolderResponse {
    pub root_path: String,
    pub style_count: usize,
    pub image_count: usize,
    pub images: Vec<BatchFolderImageItem>,
    pub styles: Vec<BatchStyleFolderItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveFailedStyleFoldersResponse {
    pub moved_count: usize,
    pub moved_source_folder_paths: Vec<String>,
    pub moved_paths: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartBatchResponse {
    pub batch_id: String,
    pub output_dir: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedImageSummary {
    pub item_id: String,
    pub style_name: Option<String>,
    pub file_path: String,
    pub file_name: String,
    pub folder_name: String,
    pub mime_type: String,
    pub duration_ms: u128,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FailedItemSummary {
    pub item_id: String,
    pub style_name: Option<String>,
    pub error: String,
    pub failure_type: String,
    pub attempts: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchProgressEvent {
    pub batch_id: String,
    pub total: usize,
    pub queued: usize,
    pub waiting: usize,
    pub running: usize,
    pub success: usize,
    pub failed: usize,
    pub canceled: usize,
    pub completed: usize,
    pub latest_result: Option<GeneratedImageSummary>,
    pub latest_error: Option<FailedItemSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchCompletedEvent {
    pub batch_id: String,
    pub output_dir: String,
    pub total: usize,
    pub success: usize,
    pub failed: usize,
    pub canceled: usize,
    pub results: Vec<GeneratedImageSummary>,
    pub failures: Vec<FailedItemSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchDebugEvent {
    pub batch_id: String,
    pub line: String,
}

#[derive(Debug, Clone)]
pub struct NormalizedImage {
    pub mime_type: String,
    pub data_url: String,
    pub bytes: Vec<u8>,
    pub extension: String,
}

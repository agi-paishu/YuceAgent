use serde_json::Value;
use tauri::{AppHandle, State};

use crate::{
    agent_runtime::{self, AgentRuntimeState},
    ark_seedance::{
        self, ArkSeedanceAssetCredentialSaveRequest, ArkSeedanceCloudAssetCreateRequest,
        ArkSeedanceCloudAssetDeleteRequest, ArkSeedanceCloudCatalog,
        ArkSeedanceCloudCatalogRequest, ArkSeedanceCloudCreateResponse,
        ArkSeedanceCloudGroupClearRequest, ArkSeedanceCloudGroupClearResponse,
        ArkSeedanceCloudGroupCreateRequest, ArkSeedanceCredentialSaveRequest,
        ArkSeedanceCredentialState, ArkSeedanceQueryRequest, ArkSeedanceSubmitRequest,
        ArkSeedanceSubmitResponse,
    },
    auth,
    engine::{self, JobRegistry, NewApiTokenUsageResponse},
    job_types::{
        CheckLocalFilesExistRequest, CleanupSmartTemplateReferenceAssetsRequest,
        CopySmartTemplateReferenceSchemeAssetsRequest,
        CopySmartTemplateReferenceSchemeAssetsResponse, DeleteSmartTemplateReferenceAssetsRequest,
        GeneratedImageSummary, ImageBatchRequest, ImportGeneratedImageRequest, LocalFileExistence,
        MoveFailedStyleFoldersResponse, PrepareBatchImagesRequest, PrepareBatchImagesResponse,
        PromptComposeRequest, PromptComposeResponse, SavePreviewImageRequest,
        SaveSmartTemplateReferenceAssetRequest, SaveSmartTemplateReferenceAssetResponse,
        ScanBatchProductFolderResponse, StageUploadRequest, StageUploadResponse,
        StartBatchResponse, TextGenerationRequest, TextGenerationResponse,
    },
    video_downloader::{self, DownloadVideoResponse},
    video_generation::{
        self, MediaPreviewRequest, SeedanceAssetDetail, SeedanceAssetDetailRequest,
        SeedanceCloudAssetList, SeedanceCloudAssetListRequest, SeedanceCloudGroup,
        SeedanceCloudGroupRequest, VideoGenerationQueryRequest, VideoGenerationSubmitRequest,
        VideoGenerationSubmitResponse, VideoRelayHealth, VideoRelayPathUploadRequest,
        VideoRelayUploadRequest, VideoRelayUploadResponse, VideoResultDownloadRequest,
        VideoResultDownloadResponse,
    },
    video_replication::{
        self, ReplicationComposeRequest, ReplicationComposeResponse, ReplicationFrameCandidate,
        ReplicationFramesExtractRequest, ReplicationProjectCreateRequest,
        ReplicationProjectCreateResponse, ReplicationProjectListRequest,
        ReplicationProjectLoadRequest, ReplicationProjectSaveRequest,
    },
    video_runtime::{
        self, VideoAnalyzeRequest, VideoAnalyzeResponse, VideoFrameExtractRequest,
        VideoFrameExtractResponse,
    },
};

macro_rules! secured_agent_command {
    ($name:ident, $inner:path, ($($arg:ident : $ty:ty),* $(,)?), $ret:ty) => {
        #[tauri::command]
        pub async fn $name(
            app: AppHandle,
            state: State<'_, AgentRuntimeState>,
            $($arg: $ty),*
        ) -> Result<$ret, String> {
            auth::require_authorized_for_business(&app)?;
            $inner(app, state, $($arg),*).await
        }
    };
}

secured_agent_command!(agent_project_open, agent_runtime::project_open, (request: agent_runtime::AgentProjectOpenRequest), agent_runtime::AgentProjectInfo);
secured_agent_command!(agent_project_select_model, agent_runtime::project_select_model, (request: agent_runtime::AgentProjectModelRequest), agent_runtime::AgentProjectInfo);
secured_agent_command!(agent_runtime_start, agent_runtime::runtime_start, (request: agent_runtime::AgentStartRequest), agent_runtime::AgentRuntimeStatus);
secured_agent_command!(
    agent_runtime_stop,
    agent_runtime::runtime_stop,
    (),
    agent_runtime::AgentRuntimeStatus
);
secured_agent_command!(
    agent_runtime_restart,
    agent_runtime::runtime_restart,
    (),
    agent_runtime::AgentRuntimeStatus
);
secured_agent_command!(
    agent_runtime_status,
    agent_runtime::runtime_status,
    (),
    agent_runtime::AgentRuntimeStatus
);
secured_agent_command!(agent_ipc_send, agent_runtime::ipc_send, (message: Value), ());
secured_agent_command!(agent_stage_attachment, agent_runtime::stage_attachment, (request: agent_runtime::AgentStageAttachmentRequest), agent_runtime::AgentStagedAttachment);
secured_agent_command!(agent_sessions_list, agent_runtime::sessions_list, (request: agent_runtime::AgentProjectRequest), Vec<agent_runtime::AgentSessionSummary>);
secured_agent_command!(agent_session_read, agent_runtime::session_read, (request: agent_runtime::AgentSessionRequest), agent_runtime::AgentSessionHistory);
secured_agent_command!(agent_mcp_get, agent_runtime::mcp_get, (request: agent_runtime::AgentProjectRequest), Value);
secured_agent_command!(agent_mcp_save, agent_runtime::mcp_save, (request: agent_runtime::AgentMcpSaveRequest), Value);
secured_agent_command!(agent_mcp_test, agent_runtime::mcp_test, (request: agent_runtime::AgentMcpTestRequest), agent_runtime::AgentMcpTestResult);
secured_agent_command!(agent_secret_set, agent_runtime::secret_set, (request: agent_runtime::AgentSecretRequest), ());
secured_agent_command!(agent_secret_remove, agent_runtime::secret_remove, (request: agent_runtime::AgentSecretRemoveRequest), ());
secured_agent_command!(agent_skills_list, agent_runtime::skills_list, (request: agent_runtime::AgentProjectRequest), Vec<agent_runtime::AgentSkillSummary>);
secured_agent_command!(agent_skill_save, agent_runtime::skill_save, (request: agent_runtime::AgentSkillSaveRequest), agent_runtime::AgentSkillSummary);
secured_agent_command!(agent_skill_remove, agent_runtime::skill_remove, (request: agent_runtime::AgentSkillRemoveRequest), ());
secured_agent_command!(agent_skill_import, agent_runtime::skill_import, (request: agent_runtime::AgentSkillImportRequest), agent_runtime::AgentSkillImportResult);
secured_agent_command!(agent_kms_list, agent_runtime::kms_list, (request: agent_runtime::AgentProjectRequest), Vec<agent_runtime::AgentKmsSummary>);
secured_agent_command!(agent_kms_read, agent_runtime::kms_read, (request: agent_runtime::AgentKmsPageRequest), String);
secured_agent_command!(agent_kms_write, agent_runtime::kms_write, (request: agent_runtime::AgentKmsWriteRequest), ());
secured_agent_command!(agent_kms_remove, agent_runtime::kms_remove, (request: agent_runtime::AgentKmsRemoveRequest), ());
secured_agent_command!(agent_kms_import, agent_runtime::kms_import, (request: agent_runtime::AgentKmsImportRequest), agent_runtime::AgentKmsSummary);
secured_agent_command!(agent_prompt_get, agent_runtime::prompt_get, (request: agent_runtime::AgentProjectRequest), agent_runtime::AgentPromptInfo);
secured_agent_command!(agent_prompts_list, agent_runtime::prompts_list, (request: agent_runtime::AgentProjectRequest), Vec<agent_runtime::AgentPromptInfo>);
secured_agent_command!(agent_prompt_save, agent_runtime::prompt_save, (request: agent_runtime::AgentPromptSaveRequest), agent_runtime::AgentPromptInfo);
secured_agent_command!(agent_prompt_reset, agent_runtime::prompt_reset, (request: agent_runtime::AgentPromptRequest), agent_runtime::AgentPromptInfo);
secured_agent_command!(agent_prompt_variables_get, agent_runtime::prompt_variables_get, (request: agent_runtime::AgentProjectRequest), agent_runtime::AgentPromptVariablesInfo);
secured_agent_command!(agent_prompt_variables_save, agent_runtime::prompt_variables_save, (request: agent_runtime::AgentPromptVariablesSaveRequest), agent_runtime::AgentPromptVariablesInfo);

#[tauri::command]
pub async fn start_image_batch(
    app: AppHandle,
    state: State<'_, JobRegistry>,
    request: ImageBatchRequest,
) -> Result<StartBatchResponse, String> {
    auth::require_authorized_for_business(&app)?;
    engine::start_image_batch(app, state, request).await
}

#[tauri::command]
pub async fn stop_image_batch(
    app: AppHandle,
    state: State<'_, JobRegistry>,
    batch_id: String,
) -> Result<(), String> {
    auth::require_authorized_for_business(&app)?;
    engine::stop_image_batch(state, batch_id).await
}

#[tauri::command]
pub async fn stop_image_item(
    app: AppHandle,
    state: State<'_, JobRegistry>,
    batch_id: String,
    item_id: String,
) -> Result<(), String> {
    auth::require_authorized_for_business(&app)?;
    engine::stop_image_item(state, batch_id, item_id).await
}

#[tauri::command]
pub fn compose_prompt_runtime(
    app: AppHandle,
    request: PromptComposeRequest,
) -> Result<PromptComposeResponse, String> {
    auth::require_authorized_for_business(&app)?;
    engine::compose_prompt_runtime(request)
}

#[tauri::command]
pub async fn run_text_generation(
    app: AppHandle,
    state: State<'_, JobRegistry>,
    request: TextGenerationRequest,
) -> Result<TextGenerationResponse, String> {
    auth::require_authorized_for_business(&app)?;
    engine::run_text_generation(app, state, request).await
}

#[tauri::command]
pub async fn cancel_text_generation(
    app: AppHandle,
    state: State<'_, JobRegistry>,
    request_id: String,
) -> Result<(), String> {
    auth::require_authorized_for_business(&app)?;
    engine::cancel_text_generation(state, request_id).await
}

#[tauri::command]
pub async fn stage_uploaded_images(
    app: AppHandle,
    request: StageUploadRequest,
) -> Result<StageUploadResponse, String> {
    auth::require_authorized_for_business(&app)?;
    engine::stage_uploaded_images(app, request).await
}

#[tauri::command]
pub async fn prepare_batch_images(
    app: AppHandle,
    request: PrepareBatchImagesRequest,
) -> Result<PrepareBatchImagesResponse, String> {
    auth::require_authorized_for_business(&app)?;
    engine::prepare_batch_images(app, request).await
}

#[tauri::command]
pub async fn import_generated_image_to_upload(
    app: AppHandle,
    request: ImportGeneratedImageRequest,
) -> Result<StageUploadResponse, String> {
    auth::require_authorized_for_business(&app)?;
    engine::import_generated_image_to_upload(app, request).await
}

#[tauri::command]
pub async fn save_preview_image(
    app: AppHandle,
    request: SavePreviewImageRequest,
) -> Result<GeneratedImageSummary, String> {
    auth::require_authorized_for_business(&app)?;
    engine::save_preview_image(app, request).await
}

#[tauri::command]
pub async fn cleanup_staged_uploads(
    app: AppHandle,
    active_file_paths: Vec<String>,
    max_age_secs: Option<u64>,
) -> Result<usize, String> {
    auth::require_authorized_for_business(&app)?;
    engine::cleanup_staged_uploads(app, active_file_paths, max_age_secs).await
}

#[tauri::command]
pub async fn save_smart_template_reference_asset(
    app: AppHandle,
    request: SaveSmartTemplateReferenceAssetRequest,
) -> Result<SaveSmartTemplateReferenceAssetResponse, String> {
    auth::require_authorized_for_business(&app)?;
    engine::save_smart_template_reference_asset(app, request).await
}

#[tauri::command]
pub async fn delete_smart_template_reference_assets(
    app: AppHandle,
    request: DeleteSmartTemplateReferenceAssetsRequest,
) -> Result<usize, String> {
    auth::require_authorized_for_business(&app)?;
    engine::delete_smart_template_reference_assets(app, request).await
}

#[tauri::command]
pub async fn copy_smart_template_reference_scheme_assets(
    app: AppHandle,
    request: CopySmartTemplateReferenceSchemeAssetsRequest,
) -> Result<CopySmartTemplateReferenceSchemeAssetsResponse, String> {
    auth::require_authorized_for_business(&app)?;
    engine::copy_smart_template_reference_scheme_assets(app, request).await
}

#[tauri::command]
pub async fn cleanup_smart_template_reference_assets(
    app: AppHandle,
    request: CleanupSmartTemplateReferenceAssetsRequest,
) -> Result<usize, String> {
    auth::require_authorized_for_business(&app)?;
    engine::cleanup_smart_template_reference_assets(app, request).await
}

#[tauri::command]
pub async fn check_local_files_exist(
    app: AppHandle,
    request: CheckLocalFilesExistRequest,
) -> Result<Vec<LocalFileExistence>, String> {
    auth::require_authorized_for_business(&app)?;
    engine::check_local_files_exist(request).await
}

#[tauri::command]
pub async fn scan_batch_product_folder(
    app: AppHandle,
    root_path: String,
) -> Result<ScanBatchProductFolderResponse, String> {
    auth::require_authorized_for_business(&app)?;
    engine::scan_batch_product_folder(root_path).await
}

#[tauri::command]
pub async fn move_failed_style_folders(
    app: AppHandle,
    source_folder_paths: Vec<String>,
) -> Result<MoveFailedStyleFoldersResponse, String> {
    auth::require_authorized_for_business(&app)?;
    engine::move_failed_style_folders(source_folder_paths).await
}

#[tauri::command]
pub async fn download_douyin_video(
    app: AppHandle,
    url: String,
) -> Result<DownloadVideoResponse, String> {
    auth::require_authorized_for_business(&app)?;
    video_downloader::download_douyin_video(url).await
}

#[tauri::command]
pub async fn run_video_analysis(
    app: AppHandle,
    state: State<'_, JobRegistry>,
    request: VideoAnalyzeRequest,
) -> Result<VideoAnalyzeResponse, String> {
    auth::require_authorized_for_business(&app)?;
    video_runtime::run_video_analysis(app, state, request).await
}

#[tauri::command]
pub async fn cancel_video_analysis(
    app: AppHandle,
    state: State<'_, JobRegistry>,
    request_id: String,
) -> Result<(), String> {
    auth::require_authorized_for_business(&app)?;
    video_runtime::cancel_video_analysis(state, request_id).await
}

#[tauri::command]
pub async fn extract_video_segment_frames(
    app: AppHandle,
    request: VideoFrameExtractRequest,
) -> Result<VideoFrameExtractResponse, String> {
    auth::require_authorized_for_business(&app)?;
    video_runtime::extract_video_segment_frames(request).await
}

#[tauri::command]
pub async fn check_video_relay(app: AppHandle) -> Result<VideoRelayHealth, String> {
    auth::require_authorized_for_business(&app)?;
    video_generation::check_video_relay().await
}

#[tauri::command]
pub async fn upload_video_relay(
    app: AppHandle,
    request: VideoRelayUploadRequest,
) -> Result<VideoRelayUploadResponse, String> {
    auth::require_authorized_for_business(&app)?;
    video_generation::upload_video_relay(request).await
}

#[tauri::command]
pub async fn upload_video_relay_path(
    app: AppHandle,
    request: VideoRelayPathUploadRequest,
) -> Result<VideoRelayUploadResponse, String> {
    auth::require_authorized_for_business(&app)?;
    video_generation::upload_video_relay_path(request).await
}

#[tauri::command]
pub async fn video_replication_project_create(
    app: AppHandle,
    request: ReplicationProjectCreateRequest,
) -> Result<ReplicationProjectCreateResponse, String> {
    auth::require_authorized_for_business(&app)?;
    video_replication::create_project(app, request).await
}

#[tauri::command]
pub async fn video_replication_project_save(
    app: AppHandle,
    request: ReplicationProjectSaveRequest,
) -> Result<(), String> {
    auth::require_authorized_for_business(&app)?;
    video_replication::save_project(request).await
}

#[tauri::command]
pub async fn video_replication_project_load(
    app: AppHandle,
    request: ReplicationProjectLoadRequest,
) -> Result<Value, String> {
    auth::require_authorized_for_business(&app)?;
    video_replication::load_project(request).await
}

#[tauri::command]
pub async fn video_replication_project_list(
    app: AppHandle,
    request: ReplicationProjectListRequest,
) -> Result<Vec<Value>, String> {
    auth::require_authorized_for_business(&app)?;
    video_replication::list_projects(request).await
}

#[tauri::command]
pub async fn video_replication_extract_frames(
    app: AppHandle,
    request: ReplicationFramesExtractRequest,
) -> Result<Vec<ReplicationFrameCandidate>, String> {
    auth::require_authorized_for_business(&app)?;
    video_replication::extract_frames(request).await
}

#[tauri::command]
pub async fn video_replication_compose(
    app: AppHandle,
    request: ReplicationComposeRequest,
) -> Result<ReplicationComposeResponse, String> {
    auth::require_authorized_for_business(&app)?;
    video_replication::compose(request).await
}

#[tauri::command]
pub async fn submit_video_generation(
    app: AppHandle,
    request: VideoGenerationSubmitRequest,
) -> Result<VideoGenerationSubmitResponse, String> {
    auth::require_authorized_for_business(&app)?;
    video_generation::submit_video_generation(request).await
}

#[tauri::command]
pub async fn query_video_generation(
    app: AppHandle,
    request: VideoGenerationQueryRequest,
) -> Result<Value, String> {
    auth::require_authorized_for_business(&app)?;
    video_generation::query_video_generation(request).await
}

#[tauri::command]
pub async fn download_generated_video(
    app: AppHandle,
    request: VideoResultDownloadRequest,
) -> Result<VideoResultDownloadResponse, String> {
    auth::require_authorized_for_business(&app)?;
    video_generation::download_generated_video(request).await
}

#[tauri::command]
pub fn allow_media_preview(app: AppHandle, request: MediaPreviewRequest) -> Result<String, String> {
    auth::require_authorized_for_business(&app)?;
    video_generation::allow_media_preview(&app, request)
}

#[tauri::command]
pub async fn get_seedance_asset_detail(
    app: AppHandle,
    request: SeedanceAssetDetailRequest,
) -> Result<SeedanceAssetDetail, String> {
    auth::require_authorized_for_business(&app)?;
    video_generation::get_seedance_asset_detail(request).await
}

#[tauri::command]
pub async fn get_seedance_cloud_group(
    app: AppHandle,
    request: SeedanceCloudGroupRequest,
) -> Result<SeedanceCloudGroup, String> {
    auth::require_authorized_for_business(&app)?;
    video_generation::get_seedance_cloud_group(request).await
}

#[tauri::command]
pub async fn list_seedance_cloud_assets(
    app: AppHandle,
    request: SeedanceCloudAssetListRequest,
) -> Result<SeedanceCloudAssetList, String> {
    auth::require_authorized_for_business(&app)?;
    video_generation::list_seedance_cloud_assets(request).await
}

#[tauri::command]
pub fn get_ark_seedance_credential_state(
    app: AppHandle,
) -> Result<ArkSeedanceCredentialState, String> {
    auth::require_authorized_for_business(&app)?;
    ark_seedance::credential_state()
}

#[tauri::command]
pub fn save_ark_seedance_credential(
    app: AppHandle,
    request: ArkSeedanceCredentialSaveRequest,
) -> Result<ArkSeedanceCredentialState, String> {
    auth::require_authorized_for_business(&app)?;
    ark_seedance::save_credential(request)
}

#[tauri::command]
pub fn clear_ark_seedance_credential(app: AppHandle) -> Result<ArkSeedanceCredentialState, String> {
    auth::require_authorized_for_business(&app)?;
    ark_seedance::clear_credential()
}

#[tauri::command]
pub async fn save_ark_seedance_asset_credential(
    app: AppHandle,
    request: ArkSeedanceAssetCredentialSaveRequest,
) -> Result<ArkSeedanceCredentialState, String> {
    auth::require_authorized_for_business(&app)?;
    ark_seedance::save_asset_credential(request).await
}

#[tauri::command]
pub fn clear_ark_seedance_asset_credential(
    app: AppHandle,
) -> Result<ArkSeedanceCredentialState, String> {
    auth::require_authorized_for_business(&app)?;
    ark_seedance::clear_asset_credential()
}

#[tauri::command]
pub async fn list_ark_seedance_cloud_catalog(
    app: AppHandle,
    request: ArkSeedanceCloudCatalogRequest,
) -> Result<ArkSeedanceCloudCatalog, String> {
    auth::require_authorized_for_business(&app)?;
    ark_seedance::list_cloud_catalog(request).await
}

#[tauri::command]
pub async fn create_ark_seedance_aigc_group(
    app: AppHandle,
    request: ArkSeedanceCloudGroupCreateRequest,
) -> Result<ArkSeedanceCloudCreateResponse, String> {
    auth::require_authorized_for_business(&app)?;
    ark_seedance::create_aigc_group(request).await
}

#[tauri::command]
pub async fn create_ark_seedance_aigc_asset(
    app: AppHandle,
    request: ArkSeedanceCloudAssetCreateRequest,
) -> Result<ArkSeedanceCloudCreateResponse, String> {
    auth::require_authorized_for_business(&app)?;
    ark_seedance::create_aigc_asset(request).await
}

#[tauri::command]
pub async fn delete_ark_seedance_aigc_asset(
    app: AppHandle,
    request: ArkSeedanceCloudAssetDeleteRequest,
) -> Result<(), String> {
    auth::require_authorized_for_business(&app)?;
    ark_seedance::delete_aigc_asset(request).await
}

#[tauri::command]
pub async fn clear_ark_seedance_aigc_group(
    app: AppHandle,
    request: ArkSeedanceCloudGroupClearRequest,
) -> Result<ArkSeedanceCloudGroupClearResponse, String> {
    auth::require_authorized_for_business(&app)?;
    ark_seedance::clear_aigc_group(request).await
}

#[tauri::command]
pub async fn submit_ark_seedance_task(
    app: AppHandle,
    request: ArkSeedanceSubmitRequest,
) -> Result<ArkSeedanceSubmitResponse, String> {
    auth::require_authorized_for_business(&app)?;
    ark_seedance::submit_task(request).await
}

#[tauri::command]
pub async fn query_ark_seedance_task(
    app: AppHandle,
    request: ArkSeedanceQueryRequest,
) -> Result<Value, String> {
    auth::require_authorized_for_business(&app)?;
    ark_seedance::query_task(request).await
}

#[tauri::command]
pub fn open_folder_in_explorer(app: AppHandle, path: String) -> Result<(), String> {
    auth::require_authorized_for_business(&app)?;
    engine::open_folder_in_explorer(path)
}

#[tauri::command]
pub fn get_default_output_dir(app: AppHandle) -> Result<String, String> {
    auth::require_authorized_for_business(&app)?;
    engine::get_default_output_dir(app)
}

#[tauri::command]
pub fn get_persisted_save_path(app: AppHandle) -> Result<Option<String>, String> {
    auth::require_authorized_for_business(&app)?;
    engine::get_persisted_save_path(app)
}

#[tauri::command]
pub fn set_persisted_save_path(app: AppHandle, save_path: String) -> Result<(), String> {
    auth::require_authorized_for_business(&app)?;
    engine::set_persisted_save_path(app, save_path)
}

#[tauri::command]
pub fn list_recent_output_images(
    app: AppHandle,
    output_dir: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<GeneratedImageSummary>, String> {
    auth::require_authorized_for_business(&app)?;
    engine::list_recent_output_images(app, output_dir, limit)
}

#[tauri::command]
pub async fn query_new_api_token_usage(
    app: AppHandle,
    endpoint: String,
    api_key: String,
    state: State<'_, JobRegistry>,
) -> Result<NewApiTokenUsageResponse, String> {
    auth::require_authorized_for_business(&app)?;
    engine::query_new_api_token_usage(endpoint, api_key, state).await
}

#[tauri::command]
pub async fn query_new_api_token_logs(
    app: AppHandle,
    endpoint: String,
    api_key: String,
) -> Result<Value, String> {
    auth::require_authorized_for_business(&app)?;
    engine::query_new_api_token_logs(endpoint, api_key).await
}

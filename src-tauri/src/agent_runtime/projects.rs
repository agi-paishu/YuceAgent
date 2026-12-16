use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

use super::{
    runtime::AgentRuntimeState,
    support::{canonical_project, safe_filename, user_visible_path},
    types::{
        AgentProjectInfo, AgentProjectModelRequest, AgentProjectOpenRequest,
        AgentStageAttachmentRequest, AgentStagedAttachment,
    },
    workspace::{
        ensure_project_workspace, save_project_model, selected_project_model,
        validate_managed_target, CHAOJIZHITI_WORKSPACE_DIR,
    },
};

const MAX_ATTACHMENT_BYTES: usize = 10 * 1024 * 1024;

pub async fn project_open(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentProjectOpenRequest,
) -> Result<AgentProjectInfo, String> {
    let project = canonical_project(&request.project_path)?;
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位项目状态目录：{error}"))?;
    let workspace = ensure_project_workspace(&app_data, &project)?;
    let model = selected_project_model(&workspace.path, &request.default_model)?;
    if !model.is_empty() {
        save_project_model(&workspace.path, &model)?;
    }
    Ok(AgentProjectInfo {
        project_path: user_visible_path(&project),
        model,
        initialized: workspace.initialized,
    })
}

pub async fn project_select_model(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentProjectModelRequest,
) -> Result<AgentProjectInfo, String> {
    let project = canonical_project(&request.project_path)?;
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位项目状态目录：{error}"))?;
    let workspace = ensure_project_workspace(&app_data, &project)?;
    let model = save_project_model(&workspace.path, &request.model)?;
    Ok(AgentProjectInfo {
        project_path: user_visible_path(&project),
        model,
        initialized: true,
    })
}

pub async fn stage_attachment(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentStageAttachmentRequest,
) -> Result<AgentStagedAttachment, String> {
    let project = canonical_project(&request.project_path)?;
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位项目状态目录：{error}"))?;
    let workspace = ensure_project_workspace(&app_data, &project)?;
    stage_attachment_for_project(&workspace.path, &request.name, &request.data_base64)
}

pub(super) fn stage_attachment_for_project(
    workspace: &Path,
    requested_name: &str,
    data_base64: &str,
) -> Result<AgentStagedAttachment, String> {
    let bytes = BASE64
        .decode(data_base64.trim())
        .map_err(|_| "附件不是有效 Base64 数据。".to_string())?;
    if bytes.len() > MAX_ATTACHMENT_BYTES {
        return Err("单个附件不能超过 10 MB。".into());
    }
    let name = safe_filename(requested_name);
    let relative = PathBuf::from(CHAOJIZHITI_WORKSPACE_DIR)
        .join("state/uploads")
        .join(Uuid::new_v4().to_string())
        .join(&name);
    let target = workspace.join(&relative);
    if let Some(parent) = target.parent() {
        validate_managed_target(workspace, parent, true)?;
        fs::create_dir_all(parent).map_err(|e| format!("创建附件目录失败：{e}"))?;
        validate_managed_target(workspace, parent, false)?;
    }
    validate_managed_target(workspace, &target, true)?;
    let write_result = (|| -> Result<(), String> {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&target)
            .map_err(|e| format!("创建附件失败：{e}"))?;
        file.write_all(&bytes)
            .map_err(|e| format!("保存附件失败：{e}"))?;
        file.flush().map_err(|e| format!("刷新附件失败：{e}"))
    })();
    if let Err(error) = write_result {
        let _ = fs::remove_file(&target);
        return Err(error);
    }
    validate_managed_target(workspace, &target, false)?;
    Ok(AgentStagedAttachment {
        name,
        // Keep the serialized field name for frontend compatibility, but use
        // an absolute path because the sidecar works from the code-project cwd.
        relative_path: user_visible_path(&target),
        bytes: bytes.len(),
    })
}

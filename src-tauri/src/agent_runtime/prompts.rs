use std::{fs, path::Path};

use tauri::{AppHandle, Manager, State};

use super::{
    global_resources::{ensure_global_workspace, sync_global_resources_from_workspace},
    prompt_store::{
        compile_prompt, prompt_default_content, prompt_definition, prompt_info, prompt_path,
        prompt_template_path, read_prompt_variables, save_prompt_variables, PROMPT_DEFINITIONS,
    },
    runtime::AgentRuntimeState,
    support::{canonical_project, write_text_file},
    types::{
        AgentProjectRequest, AgentPromptInfo, AgentPromptRequest, AgentPromptSaveRequest,
        AgentPromptVariablesInfo, AgentPromptVariablesSaveRequest,
    },
    workspace::{ensure_project_workspace, validate_managed_target},
};

fn sync_private_runtime_resources(
    app: &AppHandle,
    code_project: &Path,
    global: &Path,
) -> Result<(), String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位项目状态目录：{error}"))?;
    let workspace = ensure_project_workspace(&app_data, code_project)?;
    sync_global_resources_from_workspace(global, &workspace.path)
}

pub async fn prompt_get(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentProjectRequest,
) -> Result<AgentPromptInfo, String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    let variables = read_prompt_variables(&global)?;
    prompt_info(&global, prompt_definition("system")?, &variables)
}

pub async fn prompts_list(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentProjectRequest,
) -> Result<Vec<AgentPromptInfo>, String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    let variables = read_prompt_variables(&global)?;
    PROMPT_DEFINITIONS
        .iter()
        .map(|definition| prompt_info(&global, definition, &variables))
        .collect()
}

pub async fn prompt_save(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentPromptSaveRequest,
) -> Result<AgentPromptInfo, String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    let definition = prompt_definition(&request.name)?;
    if request.content.trim().is_empty() {
        return Err("项目提示词不能为空；如需恢复内置提示词，请使用恢复默认。".into());
    }
    let variables = read_prompt_variables(&global)?;
    let template = prompt_template_path(&global, definition);
    validate_managed_target(&global, &template, true)?;
    write_text_file(&template, &request.content)
        .map_err(|e| format!("保存项目提示词模板失败：{e}"))?;
    validate_managed_target(&global, &template, false)?;
    compile_prompt(&global, definition, &request.content, &variables)?;
    sync_private_runtime_resources(&app, &project, &global)?;
    prompt_info(&global, definition, &variables)
}

pub async fn prompt_reset(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentPromptRequest,
) -> Result<AgentPromptInfo, String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    let definition = prompt_definition(&request.name)?;
    for path in [
        prompt_template_path(&global, definition),
        prompt_path(&global, definition),
    ] {
        validate_managed_target(&global, &path, true)?;
        match fs::symlink_metadata(&path) {
            Ok(metadata) if metadata.is_file() => {
                fs::remove_file(&path).map_err(|e| format!("恢复内置提示词失败：{e}"))?;
                validate_managed_target(&global, &path, true)?;
            }
            Ok(_) => return Err("提示词目标必须是普通文件。".into()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(format!("读取提示词目标失败：{error}")),
        }
    }
    let variables = read_prompt_variables(&global)?;
    let source = prompt_default_content(definition);
    let template = prompt_template_path(&global, definition);
    validate_managed_target(&global, &template, true)?;
    write_text_file(&template, &source).map_err(|e| format!("恢复内置提示词模板失败：{e}"))?;
    validate_managed_target(&global, &template, false)?;
    compile_prompt(&global, definition, &source, &variables)?;
    sync_private_runtime_resources(&app, &project, &global)?;
    prompt_info(&global, definition, &variables)
}

pub async fn prompt_variables_get(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentProjectRequest,
) -> Result<AgentPromptVariablesInfo, String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    read_prompt_variables(&global)
}

pub async fn prompt_variables_save(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentPromptVariablesSaveRequest,
) -> Result<AgentPromptVariablesInfo, String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    let variables = save_prompt_variables(&global, &request.assistant_name, &request.user_name)?;
    sync_private_runtime_resources(&app, &project, &global)?;
    Ok(variables)
}

use tauri::{AppHandle, State};

use super::{
    credential_store::{
        is_reserved_runtime_env, read_secret_names, secret_account, write_secret_names,
        KEYRING_SERVICE,
    },
    global_resources::ensure_global_workspace,
    runtime::AgentRuntimeState,
    support::canonical_project,
    types::{AgentSecretRemoveRequest, AgentSecretRequest},
};

pub(super) fn validate_env_name(value: &str) -> Result<String, String> {
    let value = value.trim();
    let mut chars = value.chars();
    let valid_first = chars
        .next()
        .map(|c| c == '_' || c.is_ascii_alphabetic())
        .unwrap_or(false);
    if !valid_first || !chars.all(|c| c == '_' || c.is_ascii_alphanumeric()) {
        return Err("环境变量名格式无效。".into());
    }
    Ok(value.to_string())
}

pub(super) fn validate_secret_env_name(value: &str) -> Result<String, String> {
    let name = validate_env_name(value)?;
    if is_reserved_runtime_env(&name) {
        return Err(format!(
            "环境变量 {name} 由超级智体运行时管理，不能保存为 MCP 秘密。"
        ));
    }
    Ok(name)
}

pub async fn secret_set(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentSecretRequest,
) -> Result<(), String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    let name = validate_secret_env_name(&request.env_name)?;
    if request.value.is_empty() {
        return Err("秘密值不能为空。".into());
    }
    let entry = keyring::Entry::new(KEYRING_SERVICE, &secret_account(&global, &name))
        .map_err(|e| format!("打开系统凭据库失败：{e}"))?;
    entry
        .set_password(&request.value)
        .map_err(|e| format!("写入系统凭据库失败：{e}"))?;
    let mut names = read_secret_names(&global)?;
    names.insert(name);
    write_secret_names(&global, &names)
}

pub async fn secret_remove(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentSecretRemoveRequest,
) -> Result<(), String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    let name = validate_secret_env_name(&request.env_name)?;
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, &secret_account(&global, &name)) {
        let _ = entry.delete_credential();
    }
    let mut names = read_secret_names(&global)?;
    names.remove(&name);
    write_secret_names(&global, &names)
}

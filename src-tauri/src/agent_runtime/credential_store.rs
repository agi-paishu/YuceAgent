use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{collections::BTreeSet, path::Path};

use super::{
    support::{read_json, write_json},
    workspace::chaojizhiti_dir,
};

pub(super) const KEYRING_SERVICE: &str = "com.guanghe.community.agent";

pub(super) fn is_reserved_runtime_env(name: &str) -> bool {
    matches!(
        name.to_ascii_uppercase().as_str(),
        "OPENAI_COMPAT_BASE_URL"
            | "OPENAI_COMPAT_API_KEY"
            | "CHAOJIZHITI_PROJECT_ROOT"
            | "CHAOJIZHITI_AGENT_WORKSPACE_ROOT"
            | "CHAOJIZHITI_CONFIG"
            | "CHAOJIZHITI_RUNTIME_ROOT"
            | "CHAOJIZHITI_GLOBAL_KMS_ROOT"
            | "CHAOJIZHITI_BUILTIN_SKILLS_ONLY"
            | "CHAOJIZHITI_BUILTIN_SKILLS_DIR"
            | "CHAOJIZHITI_MANAGED_SKILLS_DIR"
            | "CHAOJIZHITI_MODEL_CATALOG"
            | "THCLAWS_PROJECT_ROOT"
            | "THCLAWS_AGENT_WORKSPACE_ROOT"
            | "THCLAWS_CONFIG"
            | "HOME"
            | "USERPROFILE"
    )
}

pub(super) fn secret_account(project: &Path, env_name: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(project.to_string_lossy().as_bytes());
    hasher.update(b"\0");
    hasher.update(env_name.as_bytes());
    format!("{}-{:x}", env_name, hasher.finalize())
}

fn secret_env_path(project: &Path) -> std::path::PathBuf {
    chaojizhiti_dir(project).join("secret-env.json")
}

pub(super) fn read_secret_names(project: &Path) -> Result<BTreeSet<String>, String> {
    let value = read_json(&secret_env_path(project), json!([]))?;
    let items = value
        .as_array()
        .ok_or_else(|| "secret-env.json 必须是数组。".to_string())?;
    Ok(items
        .iter()
        .filter_map(Value::as_str)
        .map(ToOwned::to_owned)
        .collect())
}

pub(super) fn write_secret_names(project: &Path, names: &BTreeSet<String>) -> Result<(), String> {
    write_json(&secret_env_path(project), &json!(names))
}

pub(super) fn load_secret_env(project: &Path) -> Result<Vec<(String, String)>, String> {
    let mut output = Vec::new();
    for name in read_secret_names(project)? {
        if is_reserved_runtime_env(&name) {
            return Err(format!("秘密环境变量 {name} 不允许覆盖超级智体运行参数。"));
        }
        let entry = keyring::Entry::new(KEYRING_SERVICE, &secret_account(project, &name))
            .map_err(|e| format!("打开系统凭据库失败：{e}"))?;
        if let Ok(value) = entry.get_password() {
            output.push((name, value));
        }
    }
    Ok(output)
}

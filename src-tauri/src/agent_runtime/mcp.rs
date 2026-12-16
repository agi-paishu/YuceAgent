use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tauri::{AppHandle, Manager, State};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

#[cfg(windows)]
use super::process::{terminate_windows_job_process_tree, WindowsJobObject};

use super::{
    credential_store::load_secret_env,
    global_resources::{ensure_global_workspace, sync_global_resources_from_workspace},
    process::terminate_process_tree,
    runtime::AgentRuntimeState,
    secrets::validate_env_name,
    support::{canonical_project, read_json, validate_segment, write_json},
    types::{AgentMcpSaveRequest, AgentMcpTestRequest, AgentMcpTestResult, AgentProjectRequest},
    workspace::{chaojizhiti_dir, ensure_project_workspace, validate_managed_target},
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

pub(super) fn validate_mcp_config(config: &Value) -> Result<(), String> {
    let root = config
        .as_object()
        .ok_or_else(|| "MCP 配置顶层必须是 JSON 对象。".to_string())?;
    for key in ["mcpServers", "disabledMcpServers"] {
        let Some(servers) = root.get(key) else {
            continue;
        };
        let servers = servers
            .as_object()
            .ok_or_else(|| format!("{key} 必须是 JSON 对象。"))?;
        for (name, server) in servers {
            validate_segment(name, "MCP")?;
            let server = server
                .as_object()
                .ok_or_else(|| format!("MCP {name} 配置必须是对象。"))?;
            let url = server
                .get("url")
                .map(|value| {
                    value
                        .as_str()
                        .filter(|value| !value.trim().is_empty())
                        .ok_or_else(|| format!("MCP {name} 的 url 必须是非空字符串。"))
                })
                .transpose()?;
            let command = server
                .get("command")
                .map(|value| {
                    value
                        .as_str()
                        .filter(|value| !value.trim().is_empty())
                        .ok_or_else(|| format!("MCP {name} 的 command 必须是非空字符串。"))
                })
                .transpose()?;
            let has_url = url.is_some();
            let has_command = command.is_some();
            if has_url == has_command {
                return Err(format!("MCP {name} 必须且只能配置 url 或 command 之一。"));
            }
            if let Some(url) = url {
                let parsed =
                    reqwest::Url::parse(url).map_err(|e| format!("MCP {name} URL 无效：{e}"))?;
                if !matches!(parsed.scheme(), "http" | "https") {
                    return Err(format!("MCP {name} URL 只支持 http 或 https。"));
                }
                if server.get("transport").and_then(Value::as_str) != Some("http") {
                    return Err(format!("MCP {name} HTTP 配置必须设置 transport=http。"));
                }
            } else if let Some(transport) = server.get("transport") {
                if transport.as_str() != Some("stdio") {
                    return Err(format!(
                        "MCP {name} command 配置的 transport 只能是 stdio。"
                    ));
                }
            }
            if let Some(args) = server.get("args") {
                if !args
                    .as_array()
                    .map(|items| items.iter().all(Value::is_string))
                    .unwrap_or(false)
                {
                    return Err(format!("MCP {name} 的 args 必须是字符串数组。"));
                }
            }
            for object_key in ["env", "headers"] {
                if let Some(values) = server.get(object_key) {
                    let Some(values) = values.as_object() else {
                        return Err(format!("MCP {name} 的 {object_key} 必须是字符串对象。"));
                    };
                    if !values.values().all(Value::is_string) {
                        return Err(format!("MCP {name} 的 {object_key} 必须是字符串对象。"));
                    }
                    if object_key == "env" {
                        for env_name in values.keys() {
                            validate_env_name(env_name).map_err(|error| {
                                format!("MCP {name} 的环境变量 {env_name} 无效：{error}")
                            })?;
                        }
                    }
                }
            }
        }
    }
    Ok(())
}

pub(super) fn mcp_config_path(project: &Path) -> PathBuf {
    chaojizhiti_dir(project).join("mcp.json")
}

pub(super) fn read_mcp_config(project: &Path) -> Result<Value, String> {
    let path = mcp_config_path(project);
    validate_managed_target(project, &path, true)?;
    let config = read_json(&path, json!({"mcpServers": {}, "disabledMcpServers": {}}))?;
    if path.exists() {
        validate_managed_target(project, &path, false)?;
    }
    validate_mcp_config(&config)?;
    Ok(config)
}

pub(super) fn write_mcp_config(project: &Path, config: &Value) -> Result<(), String> {
    validate_mcp_config(config)?;
    let path = mcp_config_path(project);
    validate_managed_target(project, &path, true)?;
    write_json(&path, config)?;
    validate_managed_target(project, &path, false)
}

pub async fn mcp_get(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentProjectRequest,
) -> Result<Value, String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    read_mcp_config(&global)
}

pub async fn mcp_save(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentMcpSaveRequest,
) -> Result<Value, String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    write_mcp_config(&global, &request.config)?;
    sync_private_runtime_resources(&app, &project, &global)?;
    Ok(request.config)
}

pub(super) fn interpolate_mcp_secret(value: &str, secrets: &BTreeMap<String, String>) -> String {
    let pattern = regex::Regex::new(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}")
        .expect("static MCP environment pattern must compile");
    pattern
        .replace_all(value, |captures: &regex::Captures<'_>| {
            let name = &captures[1];
            secrets
                .get(name)
                .cloned()
                .unwrap_or_else(|| captures[0].to_string())
        })
        .into_owned()
}

pub(super) fn resolved_mcp_process_env(
    server: &serde_json::Map<String, Value>,
    secrets: &BTreeMap<String, String>,
) -> Result<BTreeMap<String, String>, String> {
    let mut resolved = BTreeMap::new();
    if let Some(env) = server.get("env") {
        let env = env
            .as_object()
            .ok_or_else(|| "MCP 的 env 必须是字符串对象。".to_string())?;
        for (key, value) in env {
            validate_env_name(key)?;
            let value = value
                .as_str()
                .ok_or_else(|| format!("MCP 环境变量 {key} 必须是字符串。"))?;
            resolved.insert(key.clone(), interpolate_mcp_secret(value, secrets));
        }
    }
    Ok(resolved)
}

pub async fn mcp_test(
    app: AppHandle,
    _state: State<'_, AgentRuntimeState>,
    request: AgentMcpTestRequest,
) -> Result<AgentMcpTestResult, String> {
    let project = canonical_project(&request.project_path)?;
    let global = ensure_global_workspace(&app, &project)?;
    let name = validate_segment(&request.name, "MCP")?;
    let mut servers = serde_json::Map::new();
    servers.insert(name.clone(), request.server.clone());
    validate_mcp_config(&json!({"mcpServers": servers}))?;
    let server = request
        .server
        .as_object()
        .ok_or_else(|| "MCP 配置必须是对象。".to_string())?;
    let secrets: BTreeMap<String, String> = load_secret_env(&global)?.into_iter().collect();
    let initialize = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": {"name": "guang-agent-workspace", "version": env!("CARGO_PKG_VERSION")}
        }
    });

    if let Some(url) = server.get("url").and_then(Value::as_str) {
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|e| format!("创建 MCP HTTP 客户端失败：{e}"))?;
        let mut builder = client
            .post(url)
            .header("accept", "application/json, text/event-stream")
            .json(&initialize);
        if let Some(headers) = server.get("headers").and_then(Value::as_object) {
            for (key, value) in headers {
                let value = value
                    .as_str()
                    .ok_or_else(|| format!("MCP {name} Header {key} 必须是字符串。"))?;
                builder = builder.header(key, interpolate_mcp_secret(value, &secrets));
            }
        }
        let response = builder
            .send()
            .await
            .map_err(|e| format!("MCP {name} HTTP 连接失败：{e}"))?;
        let status = response.status();
        if !status.is_success() {
            return Err(format!("MCP {name} 返回 HTTP {status}。"));
        }
        let body = response
            .text()
            .await
            .map_err(|e| format!("读取 MCP {name} initialize 响应失败：{e}"))?;
        if body.contains("\"error\"")
            || (!body.contains("\"result\"") && !body.contains("serverInfo"))
        {
            return Err(format!("MCP {name} 未返回有效 initialize 结果。"));
        }
        return Ok(AgentMcpTestResult {
            ok: true,
            message: format!("MCP {name} HTTP 端点连接成功（{status}）。"),
        });
    }

    let command = server
        .get("command")
        .and_then(Value::as_str)
        .ok_or_else(|| format!("MCP {name} 缺少 command。"))?;
    let mut child_command = tokio::process::Command::new(command);
    if let Some(args) = server.get("args").and_then(Value::as_array) {
        child_command.args(args.iter().filter_map(Value::as_str));
    }
    for (key, value) in resolved_mcp_process_env(server, &secrets)? {
        child_command.env(key, value);
    }
    #[cfg(windows)]
    {
        child_command.creation_flags(0x08000000);
    }
    #[cfg(unix)]
    {
        child_command.process_group(0);
    }
    #[cfg(windows)]
    let windows_job = WindowsJobObject::create()?;
    let mut child = child_command
        .current_dir(&project)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("MCP {name} 进程启动失败：{e}"))?;
    #[cfg(windows)]
    if let Err(error) = windows_job.assign_child(&child) {
        let cleanup = terminate_process_tree(&mut child)
            .await
            .err()
            .map(|cleanup_error| format!("；清理 MCP 进程失败：{cleanup_error}"))
            .unwrap_or_default();
        return Err(format!("{error}{cleanup}"));
    }
    let handshake_result: Result<(), String> = async {
        let mut stdin = child
            .stdin
            .take()
            .ok_or_else(|| "MCP stdin 不可用。".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "MCP stdout 不可用。".to_string())?;
        stdin
            .write_all(format!("{initialize}\n").as_bytes())
            .await
            .map_err(|e| format!("发送 MCP initialize 失败：{e}"))?;
        stdin
            .flush()
            .await
            .map_err(|e| format!("刷新 MCP stdin 失败：{e}"))?;
        tokio::time::timeout(Duration::from_secs(20), async {
            let mut lines = BufReader::new(stdout).lines();
            for _ in 0..50 {
                let Some(line) = lines.next_line().await.map_err(|e| e.to_string())? else {
                    return Err("MCP 进程在 initialize 响应前退出。".to_string());
                };
                let Ok(value) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                if value.get("id") == Some(&json!(1)) {
                    if let Some(error) = value.get("error") {
                        return Err(format!("MCP initialize 失败：{error}"));
                    }
                    if value.get("result").is_some() {
                        return Ok(());
                    }
                }
            }
            Err("MCP initialize 未返回有效响应。".to_string())
        })
        .await
        .map_err(|_| format!("MCP {name} initialize 超时。"))?
    }
    .await;
    #[cfg(windows)]
    let termination_result = terminate_windows_job_process_tree(&mut child, windows_job).await;
    #[cfg(not(windows))]
    let termination_result = terminate_process_tree(&mut child).await;
    match (handshake_result, termination_result) {
        (Err(handshake), Err(termination)) => {
            return Err(format!("{handshake}；清理 MCP 进程失败：{termination}"));
        }
        (Err(handshake), Ok(())) => return Err(handshake),
        (Ok(()), Err(termination)) => {
            return Err(format!("清理 MCP 进程失败：{termination}"));
        }
        (Ok(()), Ok(())) => {}
    }
    Ok(AgentMcpTestResult {
        ok: true,
        message: format!("MCP {name} stdio initialize 成功。"),
    })
}

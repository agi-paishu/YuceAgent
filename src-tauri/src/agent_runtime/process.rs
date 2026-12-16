use serde_json::Value;
use sha2::{Digest, Sha256};
#[cfg(windows)]
use std::{
    ffi::c_void,
    mem::size_of,
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    ptr,
};
use std::{
    fs::File,
    io::Read,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tauri::{AppHandle, Manager};
use tokio::process::Child;

#[cfg(windows)]
const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS: i32 = 9;
#[cfg(windows)]
const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x0000_2000;

#[cfg(windows)]
#[repr(C)]
#[derive(Default)]
struct JobObjectBasicLimitInformation {
    _per_process_user_time_limit: i64,
    _per_job_user_time_limit: i64,
    limit_flags: u32,
    _minimum_working_set_size: usize,
    _maximum_working_set_size: usize,
    _active_process_limit: u32,
    _affinity: usize,
    _priority_class: u32,
    _scheduling_class: u32,
}

#[cfg(windows)]
#[repr(C)]
#[derive(Default)]
struct IoCounters {
    _read_operation_count: u64,
    _write_operation_count: u64,
    _other_operation_count: u64,
    _read_transfer_count: u64,
    _write_transfer_count: u64,
    _other_transfer_count: u64,
}

#[cfg(windows)]
#[repr(C)]
#[derive(Default)]
struct JobObjectExtendedLimitInformation {
    basic_limit_information: JobObjectBasicLimitInformation,
    _io_info: IoCounters,
    _process_memory_limit: usize,
    _job_memory_limit: usize,
    _peak_process_memory_used: usize,
    _peak_job_memory_used: usize,
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    #[link_name = "CreateJobObjectW"]
    fn create_job_object_w(attributes: *const c_void, name: *const u16) -> *mut c_void;
    #[link_name = "SetInformationJobObject"]
    fn set_information_job_object(
        job: *mut c_void,
        information_class: i32,
        information: *mut c_void,
        information_length: u32,
    ) -> i32;
    #[link_name = "AssignProcessToJobObject"]
    fn assign_process_to_job_object(job: *mut c_void, process: *mut c_void) -> i32;
}

/// Owns the only application handle to a Windows Job Object configured with
/// `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`. Dropping this value therefore kills
/// the sidecar and every descendant that inherited the job membership.
#[cfg(windows)]
pub(super) struct WindowsJobObject {
    handle: OwnedHandle,
}

#[cfg(windows)]
impl WindowsJobObject {
    pub(super) fn create() -> Result<Self, String> {
        let raw_handle = unsafe { create_job_object_w(ptr::null(), ptr::null()) };
        if raw_handle.is_null() {
            return Err(format!(
                "创建 Windows Job Object 失败：{}",
                std::io::Error::last_os_error()
            ));
        }
        let handle = unsafe { OwnedHandle::from_raw_handle(raw_handle) };
        let mut information = JobObjectExtendedLimitInformation::default();
        information.basic_limit_information.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let configured = unsafe {
            set_information_job_object(
                handle.as_raw_handle(),
                JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS,
                (&mut information as *mut JobObjectExtendedLimitInformation).cast(),
                size_of::<JobObjectExtendedLimitInformation>() as u32,
            )
        };
        if configured == 0 {
            return Err(format!(
                "配置 Windows Job Object 失败：{}",
                std::io::Error::last_os_error()
            ));
        }
        Ok(Self { handle })
    }

    pub(super) fn assign_child(&self, child: &Child) -> Result<(), String> {
        let process = child
            .raw_handle()
            .ok_or_else(|| "超级智体进程已在绑定 Windows Job Object 前退出。".to_string())?;
        let assigned =
            unsafe { assign_process_to_job_object(self.handle.as_raw_handle(), process) };
        if assigned == 0 {
            return Err(format!(
                "将超级智体加入 Windows Job Object 失败：{}",
                std::io::Error::last_os_error()
            ));
        }
        Ok(())
    }
}

fn engine_target_name() -> &'static str {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        "chaojizhiti-x86_64-pc-windows-msvc.exe"
    }
    #[cfg(all(target_os = "windows", target_arch = "aarch64"))]
    {
        "chaojizhiti-aarch64-pc-windows-msvc.exe"
    }
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        "chaojizhiti-aarch64-apple-darwin"
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        "chaojizhiti-x86_64-apple-darwin"
    }
    #[cfg(not(any(
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "windows", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64")
    )))]
    {
        "chaojizhiti"
    }
}

pub(super) fn resolve_engine(app: &AppHandle) -> Result<PathBuf, String> {
    let mut candidates = Vec::new();
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join(engine_target_name()),
    );
    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join(engine_target_name()));
        candidates.push(resource_dir.join("binaries").join(engine_target_name()));
        candidates.push(resource_dir.join(if cfg!(windows) {
            "chaojizhiti.exe"
        } else {
            "chaojizhiti"
        }));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            candidates.push(parent.join(if cfg!(windows) {
                "chaojizhiti.exe"
            } else {
                "chaojizhiti"
            }));
            candidates.push(parent.join(engine_target_name()));
        }
    }
    let engine = candidates
        .into_iter()
        .find(|path| path.is_file())
        .ok_or_else(|| {
            "未找到超级智体运行引擎。请先运行 npm run chaojizhiti:prepare。".to_string()
        })?;
    verify_engine_sha256(&engine)?;
    Ok(engine)
}

fn locked_engine_sha256() -> Result<String, String> {
    let lock: Value = serde_json::from_str(include_str!(
        "../../../configs/chaojizhiti-sidecar.lock.json"
    ))
    .map_err(|_| "超级智体运行引擎锁文件无效。".to_string())?;
    lock.get("fork")
        .and_then(|fork| fork.get("binarySha256"))
        .and_then(|hashes| hashes.get(engine_target_name()))
        .and_then(Value::as_str)
        .filter(|hash| hash.len() == 64 && hash.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .map(|hash| hash.to_ascii_lowercase())
        .ok_or_else(|| {
            format!(
                "超级智体运行引擎缺少当前平台的 SHA-256 锁定值：{}。",
                engine_target_name()
            )
        })
}

pub(super) fn engine_sha256(engine: &Path) -> Result<String, String> {
    let mut file =
        File::open(engine).map_err(|error| format!("读取超级智体运行引擎失败：{error}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0_u8; 64 * 1024];
    loop {
        let count = file
            .read(&mut buffer)
            .map_err(|error| format!("读取超级智体运行引擎失败：{error}"))?;
        if count == 0 {
            break;
        }
        hasher.update(&buffer[..count]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

pub(super) fn verify_engine_sha256(engine: &Path) -> Result<(), String> {
    let expected = locked_engine_sha256()?;
    let actual = engine_sha256(engine)?;
    if actual != expected {
        return Err(
            "超级智体运行引擎 SHA-256 不匹配，请重新执行 npm run chaojizhiti:prepare。".into(),
        );
    }
    Ok(())
}

pub(super) fn validate_engine_capabilities(value: &Value) -> Result<(), String> {
    let required = [
        ("product", Value::String("chaojizhiti".into())),
        ("engineVersion", Value::String("0.97.0".into())),
        (
            "upstreamCommit",
            Value::String("b60a92290cdc7a5683a206533258107adcf41ce0".into()),
        ),
        ("schema", Value::Number(1.into())),
        (
            "capability",
            Value::String("chaojizhiti-runtime-roots-v1".into()),
        ),
        ("runtimeRoot", Value::Bool(true)),
        ("projectRoot", Value::Bool(true)),
        ("runtimeReadOnlySandbox", Value::Bool(true)),
        ("managedSkills", Value::Bool(true)),
        ("globalKmsRoot", Value::Bool(true)),
        ("structuredTurnResources", Value::Bool(true)),
        ("strictTurnKmsAllowlist", Value::Bool(true)),
        ("brandedEnvironmentOnly", Value::Bool(true)),
        ("legacyEnvironmentAutoload", Value::Bool(false)),
        (
            "configEnvironment",
            Value::String("CHAOJIZHITI_CONFIG".into()),
        ),
        (
            "managedSkillsDirectoryEnvironment",
            Value::String("CHAOJIZHITI_MANAGED_SKILLS_DIR".into()),
        ),
    ];
    for (field, expected) in required {
        if value.get(field) != Some(&expected) {
            return Err(format!("超级智体运行引擎缺少必需能力：{field}。"));
        }
    }
    Ok(())
}

pub(super) async fn verify_engine_capabilities(engine: &Path) -> Result<(), String> {
    verify_engine_sha256(engine)?;
    let mut command = tokio::process::Command::new(engine);
    command
        .arg("--chaojizhiti-capabilities")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x08000000);

    let output = tokio::time::timeout(Duration::from_secs(5), command.output())
        .await
        .map_err(|_| "超级智体运行引擎能力校验超时。".to_string())?
        .map_err(|error| format!("无法执行超级智体运行引擎能力校验：{error}"))?;
    if !output.status.success() {
        return Err(
            "超级智体运行引擎不是本产品锁定的定制版本，请重新执行 npm run chaojizhiti:prepare。"
                .into(),
        );
    }
    if output.stdout.len() > 64 * 1024 {
        return Err("超级智体运行引擎能力输出异常。".into());
    }
    let value: Value = serde_json::from_slice(&output.stdout).map_err(|_| {
        "超级智体运行引擎能力输出无效，请重新执行 npm run chaojizhiti:prepare。".to_string()
    })?;
    validate_engine_capabilities(&value)
}

pub(super) fn free_loopback_port() -> Result<u16, String> {
    let listener = std::net::TcpListener::bind(("127.0.0.1", 0))
        .map_err(|e| format!("分配本地 Agent 端口失败：{e}"))?;
    listener
        .local_addr()
        .map(|addr| addr.port())
        .map_err(|e| format!("读取本地 Agent 端口失败：{e}"))
}

pub(super) async fn terminate_process_tree(child: &mut Child) -> Result<(), String> {
    let Some(pid) = child.id() else {
        return child
            .wait()
            .await
            .map(|_| ())
            .map_err(|error| format!("等待超级智体进程退出失败：{error}"));
    };

    #[cfg(windows)]
    {
        terminate_windows_process_tree(child, pid).await
    }
    #[cfg(unix)]
    {
        terminate_unix_process_group(child, pid).await
    }
    #[cfg(not(any(windows, unix)))]
    {
        force_root_process_exit(child).await
    }
}

async fn wait_for_root_exit(child: &mut Child, timeout: Duration) -> Result<bool, String> {
    let deadline = tokio::time::Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => return Ok(true),
            Ok(None) if tokio::time::Instant::now() < deadline => {
                tokio::time::sleep(Duration::from_millis(25)).await;
            }
            Ok(None) => return Ok(false),
            Err(error) => return Err(format!("读取超级智体主进程状态失败：{error}")),
        }
    }
}

async fn force_root_process_exit(child: &mut Child) -> Result<(), String> {
    if wait_for_root_exit(child, Duration::from_millis(1)).await? {
        return Ok(());
    }
    if let Err(kill_error) = child.kill().await {
        return match child.try_wait() {
            Ok(Some(_)) => Ok(()),
            Ok(None) => Err(format!("强制终止超级智体主进程失败：{kill_error}")),
            Err(wait_error) => Err(format!(
                "强制终止超级智体主进程失败：{kill_error}；读取主进程状态失败：{wait_error}"
            )),
        };
    }
    child
        .wait()
        .await
        .map(|_| ())
        .map_err(|error| format!("等待强制终止的超级智体主进程失败：{error}"))
}

#[cfg(windows)]
pub(super) async fn terminate_windows_job_process_tree(
    child: &mut Child,
    job: WindowsJobObject,
) -> Result<(), String> {
    // OwnedHandle closes here. KILL_ON_JOB_CLOSE applies even when the root
    // process has already exited, which is the case taskkill /T cannot cover.
    drop(job);
    if wait_for_root_exit(child, Duration::from_secs(5)).await? {
        return Ok(());
    }
    let cleanup = force_root_process_exit(child).await;
    match cleanup {
        Ok(()) => {
            Err("关闭 Windows Job Object 后超级智体主进程未及时退出，已额外强制终止。".into())
        }
        Err(error) => Err(format!(
            "关闭 Windows Job Object 后超级智体主进程仍未退出；{error}"
        )),
    }
}

#[cfg(windows)]
async fn terminate_windows_process_tree(child: &mut Child, pid: u32) -> Result<(), String> {
    let mut command = tokio::process::Command::new("taskkill.exe");
    command
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    command.creation_flags(0x08000000);
    let tree_result = command
        .status()
        .await
        .map_err(|error| format!("执行 Windows 进程树终止失败：{error}"))
        .and_then(|status| {
            if status.success() {
                Ok(())
            } else {
                Err(format!("Windows 进程树终止返回非零状态：{status}"))
            }
        });

    if let Err(tree_error) = tree_result {
        let cleanup = force_root_process_exit(child)
            .await
            .err()
            .map(|error| format!("；{error}"))
            .unwrap_or_default();
        return Err(format!("{tree_error}{cleanup}"));
    }

    if wait_for_root_exit(child, Duration::from_secs(5)).await? {
        return Ok(());
    }
    let cleanup = force_root_process_exit(child)
        .await
        .err()
        .map(|error| format!("；{error}"))
        .unwrap_or_default();
    Err(format!("Windows 进程树终止成功后主进程仍未退出{cleanup}"))
}

#[cfg(unix)]
#[derive(Clone, Copy, PartialEq, Eq)]
enum UnixSignalOutcome {
    Delivered,
    Missing,
}

#[cfg(unix)]
async fn send_unix_group_signal(
    process_group: u32,
    signal: &str,
) -> Result<UnixSignalOutcome, String> {
    let output = tokio::process::Command::new("/bin/kill")
        .args([signal, &format!("-{process_group}")])
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .output()
        .await
        .map_err(|error| format!("执行 Unix 进程组信号 {signal} 失败：{error}"))?;
    if output.status.success() {
        return Ok(UnixSignalOutcome::Delivered);
    }
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_owned();
    if stderr.to_ascii_lowercase().contains("no such process") {
        return Ok(UnixSignalOutcome::Missing);
    }
    Err(format!(
        "Unix 进程组信号 {signal} 返回非零状态：{}{}",
        output.status,
        if stderr.is_empty() {
            String::new()
        } else {
            format!("（{stderr}）")
        }
    ))
}

#[cfg(unix)]
async fn unix_process_group_exists(process_group: u32) -> Result<bool, String> {
    match send_unix_group_signal(process_group, "-0").await? {
        UnixSignalOutcome::Delivered => Ok(true),
        UnixSignalOutcome::Missing => Ok(false),
    }
}

#[cfg(unix)]
async fn wait_for_unix_process_group_exit(
    process_group: u32,
    timeout: Duration,
) -> Result<bool, String> {
    let deadline = tokio::time::Instant::now() + timeout;
    loop {
        if !unix_process_group_exists(process_group).await? {
            return Ok(true);
        }
        if tokio::time::Instant::now() >= deadline {
            return Ok(false);
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
}

#[cfg(unix)]
async fn terminate_unix_process_group(child: &mut Child, process_group: u32) -> Result<(), String> {
    let term_outcome = send_unix_group_signal(process_group, "-TERM").await;
    if let Err(term_error) = term_outcome {
        let cleanup = force_root_process_exit(child)
            .await
            .err()
            .map(|error| format!("；{error}"))
            .unwrap_or_default();
        return Err(format!("{term_error}{cleanup}"));
    }

    let root_exited = wait_for_root_exit(child, Duration::from_millis(750)).await?;
    let group_exists = match unix_process_group_exists(process_group).await {
        Ok(exists) => exists,
        Err(probe_error) => {
            let cleanup = force_root_process_exit(child)
                .await
                .err()
                .map(|error| format!("；{error}"))
                .unwrap_or_default();
            return Err(format!("{probe_error}{cleanup}"));
        }
    };
    if group_exists {
        match send_unix_group_signal(process_group, "-KILL").await {
            Ok(UnixSignalOutcome::Delivered | UnixSignalOutcome::Missing) => {}
            Err(kill_error) => {
                let cleanup = force_root_process_exit(child)
                    .await
                    .err()
                    .map(|error| format!("；{error}"))
                    .unwrap_or_default();
                return Err(format!("{kill_error}{cleanup}"));
            }
        }
    } else if !root_exited {
        let cleanup = force_root_process_exit(child).await;
        return match cleanup {
            Ok(()) => Err("Unix 进程组已消失，但超级智体主进程仍在运行。".into()),
            Err(error) => Err(format!(
                "Unix 进程组已消失，但超级智体主进程仍在运行；{error}"
            )),
        };
    }

    if !root_exited && !wait_for_root_exit(child, Duration::from_secs(5)).await? {
        let cleanup = force_root_process_exit(child)
            .await
            .err()
            .map(|error| format!("；{error}"))
            .unwrap_or_default();
        return Err(format!("Unix 进程组终止后主进程仍未退出{cleanup}"));
    }
    if !wait_for_unix_process_group_exit(process_group, Duration::from_secs(2)).await? {
        return Err("强制终止后 Unix 进程组仍然存在。".into());
    }
    Ok(())
}

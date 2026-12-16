use std::{fs, path::Path, process::Stdio, time::Duration};

#[cfg(any(windows, unix))]
use std::process::Command as StdCommand;

#[cfg(windows)]
use super::super::process::{terminate_windows_job_process_tree, WindowsJobObject};
use super::{
    super::process::{
        engine_sha256, terminate_process_tree, validate_engine_capabilities, verify_engine_sha256,
    },
    TestProject,
};
#[cfg(windows)]
use tokio::io::AsyncWriteExt;

async fn wait_for_pid_file(path: &Path) -> u32 {
    for _ in 0..200 {
        if let Ok(value) = fs::read_to_string(path) {
            if let Ok(pid) = value.trim().parse() {
                return pid;
            }
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!("未在期限内读取到测试进程 PID：{}", path.display());
}

#[test]
fn custom_engine_capability_contract_rejects_upstream_or_incomplete_binaries() {
    let valid = serde_json::json!({
        "product": "chaojizhiti",
        "engineVersion": "0.97.0",
        "upstreamCommit": "b60a92290cdc7a5683a206533258107adcf41ce0",
        "schema": 1,
        "capability": "chaojizhiti-runtime-roots-v1",
        "runtimeRoot": true,
        "projectRoot": true,
        "runtimeReadOnlySandbox": true,
        "managedSkills": true,
        "globalKmsRoot": true,
        "structuredTurnResources": true,
        "strictTurnKmsAllowlist": true,
        "brandedEnvironmentOnly": true,
        "legacyEnvironmentAutoload": false,
        "configEnvironment": "CHAOJIZHITI_CONFIG",
        "managedSkillsDirectoryEnvironment": "CHAOJIZHITI_MANAGED_SKILLS_DIR"
    });
    validate_engine_capabilities(&valid).unwrap();

    let mut incomplete = valid.clone();
    incomplete["structuredTurnResources"] = serde_json::Value::Bool(false);
    assert!(validate_engine_capabilities(&incomplete)
        .unwrap_err()
        .contains("structuredTurnResources"));
    let mut permissive_kms = valid.clone();
    permissive_kms["strictTurnKmsAllowlist"] = serde_json::Value::Bool(false);
    assert!(validate_engine_capabilities(&permissive_kms)
        .unwrap_err()
        .contains("strictTurnKmsAllowlist"));
    let mut legacy_autoload = valid.clone();
    legacy_autoload["legacyEnvironmentAutoload"] = serde_json::Value::Bool(true);
    assert!(validate_engine_capabilities(&legacy_autoload)
        .unwrap_err()
        .contains("legacyEnvironmentAutoload"));
    assert!(validate_engine_capabilities(&serde_json::json!({
        "product": "thclaws",
        "engineVersion": "0.97.0"
    }))
    .is_err());
}

#[test]
fn locked_engine_hash_rejects_replaced_binary() {
    let project = TestProject::new();
    let replacement = project.0.join(if cfg!(windows) {
        "chaojizhiti.exe"
    } else {
        "chaojizhiti"
    });
    fs::write(&replacement, b"not the locked product sidecar").unwrap();
    assert_eq!(
        engine_sha256(&replacement).unwrap(),
        "12db4ba3834b9a7b82086e8af5cccebc8bca43588043f38b2bf785226da9a86b"
    );
    assert!(verify_engine_sha256(&replacement)
        .unwrap_err()
        .contains("SHA-256"));
}

#[cfg(all(windows, target_arch = "x86_64"))]
#[test]
fn bundled_engine_matches_the_compile_time_hash_lock() {
    let engine = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("binaries")
        .join("chaojizhiti-x86_64-pc-windows-msvc.exe");
    verify_engine_sha256(&engine).unwrap();
}

#[cfg(unix)]
fn unix_pid_exists(pid: u32) -> bool {
    StdCommand::new("/bin/kill")
        .args(["-0", &pid.to_string()])
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success())
}

#[cfg(unix)]
async fn wait_for_unix_pid_exit(pid: u32) -> bool {
    for _ in 0..80 {
        if !unix_pid_exists(pid) {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    false
}

#[cfg(unix)]
#[test]
fn unix_termination_kills_term_ignoring_children_after_the_root_exits() {
    tauri::async_runtime::block_on(async {
        let project = TestProject::new();
        let child_pid_file = project.0.join("child.pid");
        let grandchild_pid_file = project.0.join("grandchild.pid");
        let script = r#"
child_pid_file=$1
grandchild_pid_file=$2
(
  trap '' TERM
  (
    trap '' TERM
    while :; do sleep 30; done
  ) &
  printf '%s' "$!" > "$grandchild_pid_file"
  while :; do sleep 30; done
) &
printf '%s' "$!" > "$child_pid_file"
wait
"#;
        let mut command = tokio::process::Command::new("/bin/sh");
        command
            .args([
                "-c",
                script,
                "process-tree-test",
                child_pid_file.to_str().unwrap(),
                grandchild_pid_file.to_str().unwrap(),
            ])
            .process_group(0)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        let mut root = command.spawn().unwrap();
        let root_pid = root.id().unwrap();
        let child_pid = wait_for_pid_file(&child_pid_file).await;
        let grandchild_pid = wait_for_pid_file(&grandchild_pid_file).await;
        assert!(unix_pid_exists(root_pid));
        assert!(unix_pid_exists(child_pid));
        assert!(unix_pid_exists(grandchild_pid));

        terminate_process_tree(&mut root).await.unwrap();

        assert!(root.try_wait().unwrap().is_some());
        assert!(wait_for_unix_pid_exit(root_pid).await);
        assert!(wait_for_unix_pid_exit(child_pid).await);
        assert!(wait_for_unix_pid_exit(grandchild_pid).await);
    });
}

#[cfg(windows)]
fn powershell_literal(path: &Path) -> String {
    path.display().to_string().replace('\'', "''")
}

#[cfg(windows)]
fn windows_pid_exists(pid: u32) -> bool {
    use std::os::windows::process::CommandExt;

    let mut command = StdCommand::new("powershell.exe");
    command
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            &format!(
                "if (Get-Process -Id {pid} -ErrorAction SilentlyContinue) {{ exit 0 }} else {{ exit 1 }}"
            ),
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(0x08000000);
    command.status().is_ok_and(|status| status.success())
}

#[cfg(windows)]
async fn wait_for_windows_pid_exit(pid: u32) -> bool {
    for _ in 0..80 {
        if !windows_pid_exists(pid) {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    false
}

#[cfg(windows)]
fn cleanup_windows_pid(pid: u32) {
    use std::os::windows::process::CommandExt;

    let mut command = StdCommand::new("taskkill.exe");
    command
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(0x08000000);
    let _ = command.status();
}

#[cfg(windows)]
struct WindowsPidGuard(Vec<u32>);

#[cfg(windows)]
impl Drop for WindowsPidGuard {
    fn drop(&mut self) {
        for pid in self.0.iter().copied() {
            cleanup_windows_pid(pid);
        }
    }
}

#[cfg(windows)]
#[test]
fn windows_termination_reports_taskkill_result_and_reaps_the_root() {
    tauri::async_runtime::block_on(async {
        let project = TestProject::new();
        let grandchild_script = project.0.join("grandchild.ps1");
        let child_script = project.0.join("child.ps1");
        let root_script = project.0.join("root.ps1");
        let child_pid_file = project.0.join("child.pid");
        let grandchild_pid_file = project.0.join("grandchild.pid");
        fs::write(&grandchild_script, "Start-Sleep -Seconds 30\n").unwrap();
        fs::write(
            &child_script,
            format!(
                "$grandchild = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File','{}') -PassThru -WindowStyle Hidden\nSet-Content -LiteralPath '{}' -Value $grandchild.Id\nStart-Sleep -Seconds 30\n",
                powershell_literal(&grandchild_script),
                powershell_literal(&grandchild_pid_file),
            ),
        )
        .unwrap();
        fs::write(
            &root_script,
            format!(
                "$child = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File','{}') -PassThru -WindowStyle Hidden\nSet-Content -LiteralPath '{}' -Value $child.Id\nStart-Sleep -Seconds 30\n",
                powershell_literal(&child_script),
                powershell_literal(&child_pid_file),
            ),
        )
        .unwrap();

        let mut command = tokio::process::Command::new("powershell.exe");
        command
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                root_script.to_str().unwrap(),
            ])
            .creation_flags(0x08000000)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        let mut root = command.spawn().unwrap();
        let child_pid = wait_for_pid_file(&child_pid_file).await;
        let grandchild_pid = wait_for_pid_file(&grandchild_pid_file).await;
        assert!(windows_pid_exists(child_pid));
        assert!(windows_pid_exists(grandchild_pid));

        let result = terminate_process_tree(&mut root).await;

        assert!(root.try_wait().unwrap().is_some());
        match result {
            Ok(()) => {
                assert!(wait_for_windows_pid_exit(child_pid).await);
                assert!(wait_for_windows_pid_exit(grandchild_pid).await);
            }
            Err(error) => {
                assert!(error.contains("Windows 进程树终止"));
                cleanup_windows_pid(child_pid);
                cleanup_windows_pid(grandchild_pid);
            }
        }
    });
}

#[cfg(windows)]
#[test]
fn windows_job_close_kills_descendants_after_the_root_exits() {
    tauri::async_runtime::block_on(async {
        let project = TestProject::new();
        let grandchild_script = project.0.join("job-grandchild.ps1");
        let child_script = project.0.join("job-child.ps1");
        let root_script = project.0.join("job-root.ps1");
        let child_pid_file = project.0.join("job-child.pid");
        let grandchild_pid_file = project.0.join("job-grandchild.pid");
        fs::write(&grandchild_script, "Start-Sleep -Seconds 30\n").unwrap();
        fs::write(
            &child_script,
            format!(
                "$grandchild = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File','{}') -PassThru -WindowStyle Hidden\nSet-Content -LiteralPath '{}' -Value $grandchild.Id\nStart-Sleep -Seconds 30\n",
                powershell_literal(&grandchild_script),
                powershell_literal(&grandchild_pid_file),
            ),
        )
        .unwrap();
        fs::write(
            &root_script,
            format!(
                "$null = [Console]::In.ReadLine()\n$child = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File','{}') -PassThru -WindowStyle Hidden\nSet-Content -LiteralPath '{}' -Value $child.Id\n",
                powershell_literal(&child_script),
                powershell_literal(&child_pid_file),
            ),
        )
        .unwrap();

        let job = WindowsJobObject::create().unwrap();
        let mut command = tokio::process::Command::new("powershell.exe");
        command
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                root_script.to_str().unwrap(),
            ])
            .creation_flags(0x08000000)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        let mut root = command.spawn().unwrap();
        job.assign_child(&root).unwrap();
        let mut stdin = root.stdin.take().unwrap();
        stdin.write_all(b"start\n").await.unwrap();
        stdin.flush().await.unwrap();
        drop(stdin);

        let child_pid = wait_for_pid_file(&child_pid_file).await;
        let mut pid_guard = WindowsPidGuard(vec![child_pid]);
        let grandchild_pid = wait_for_pid_file(&grandchild_pid_file).await;
        pid_guard.0.push(grandchild_pid);
        let root_status = tokio::time::timeout(Duration::from_secs(5), root.wait())
            .await
            .expect("root process must exit before the job closes")
            .unwrap();
        assert!(root_status.success());
        assert!(windows_pid_exists(child_pid));
        assert!(windows_pid_exists(grandchild_pid));

        terminate_windows_job_process_tree(&mut root, job)
            .await
            .unwrap();

        assert!(wait_for_windows_pid_exit(child_pid).await);
        assert!(wait_for_windows_pid_exit(grandchild_pid).await);
    });
}

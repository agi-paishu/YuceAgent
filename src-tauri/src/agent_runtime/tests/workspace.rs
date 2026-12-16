use std::fs;

#[cfg(any(unix, windows))]
use std::path::{Path, PathBuf};
#[cfg(windows)]
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

use serde_json::json;

use super::{
    super::{
        global_resources::{
            ensure_global_workspace_root, global_runtime_home, global_skills_directory,
            initialize_global_builtin_skills, initialize_global_prompt_variables,
            sync_global_resources_from_workspace,
        },
        prompt_store::{
            prompt_definition, prompt_path, prompt_template_path, prompt_variables_path,
            read_prompt_variables,
        },
        sessions::{
            protect_project_sessions, remove_session, session_backup_directory, session_directory,
        },
        skills::builtin_skill_summaries,
        support::write_json,
        workspace::{
            chaojizhiti_dir, ensure_project_layout, ensure_project_workspace,
            migrate_legacy_workspace, project_workspace_path, read_settings, save_project_model,
            validate_managed_target, LEGACY_WORKSPACE_DIR, PROJECT_WORKSPACES_DIR,
        },
    },
    TestProject,
};

#[test]
fn new_project_layout_does_not_create_a_project_skills_directory() {
    let project = TestProject::new();

    ensure_project_layout(&project.0).unwrap();

    assert!(!chaojizhiti_dir(&project.0).join("skills").exists());
}

#[test]
fn project_workspace_paths_are_stable_and_isolate_same_named_code_projects() {
    let app_data = TestProject::new();
    let code_roots = TestProject::new();
    let first = code_roots.0.join("first/repository");
    let second = code_roots.0.join("second/repository");
    fs::create_dir_all(&first).unwrap();
    fs::create_dir_all(&second).unwrap();
    let first = fs::canonicalize(first).unwrap();
    let second = fs::canonicalize(second).unwrap();

    let first_path = project_workspace_path(&app_data.0, &first);
    let repeated = project_workspace_path(&app_data.0, &first);
    let second_path = project_workspace_path(&app_data.0, &second);

    assert_eq!(first_path, repeated);
    assert_ne!(first_path, second_path);
    assert_eq!(
        first_path.parent().unwrap(),
        app_data.0.join(PROJECT_WORKSPACES_DIR)
    );
    let identifier = first_path.file_name().unwrap().to_string_lossy();
    assert_eq!(identifier.len(), 64);
    assert!(identifier
        .chars()
        .all(|character| character.is_ascii_hexdigit()));
    assert!(!first_path.exists());
}

#[test]
fn new_code_projects_keep_all_agent_state_in_app_data() {
    let app_data = TestProject::new();
    let code_project = TestProject::new();
    let canonical_code_project = fs::canonicalize(&code_project.0).unwrap();

    let workspace = ensure_project_workspace(&app_data.0, &canonical_code_project).unwrap();

    assert!(!workspace.initialized);
    assert!(workspace
        .path
        .starts_with(fs::canonicalize(app_data.0.join(PROJECT_WORKSPACES_DIR)).unwrap()));
    assert!(chaojizhiti_dir(&workspace.path).is_dir());
    assert!(workspace.path.join("project-workspace.json").is_file());
    assert!(!code_project.0.join(LEGACY_WORKSPACE_DIR).exists());
    assert!(!chaojizhiti_dir(&code_project.0).exists());

    let reopened = ensure_project_workspace(&app_data.0, &canonical_code_project).unwrap();
    assert!(reopened.initialized);
    assert_eq!(reopened.path, workspace.path);
}

#[test]
fn session_helpers_only_touch_the_internal_project_workspace() {
    let app_data = TestProject::new();
    let code_project = TestProject::new();
    let canonical_code_project = fs::canonicalize(&code_project.0).unwrap();
    let workspace = ensure_project_workspace(&app_data.0, &canonical_code_project).unwrap();
    let session = session_directory(&workspace.path).join("internal-session.jsonl");
    fs::write(&session, "session-state").unwrap();

    protect_project_sessions(&workspace.path).unwrap();
    let backup = session_backup_directory(&workspace.path).join("internal-session.jsonl");
    assert!(backup.is_file());
    remove_session(&workspace.path, "internal-session").unwrap();

    assert!(!session.exists());
    assert!(!backup.exists());
    assert!(!chaojizhiti_dir(&canonical_code_project).exists());
    assert!(!canonical_code_project.join(LEGACY_WORKSPACE_DIR).exists());
}

#[test]
fn legacy_code_project_state_is_copied_without_overwrite_or_source_mutation() {
    let app_data = TestProject::new();
    let code_project = TestProject::new();
    let canonical_code_project = fs::canonicalize(&code_project.0).unwrap();
    let legacy_state = chaojizhiti_dir(&canonical_code_project);
    fs::create_dir_all(legacy_state.join("state/sessions")).unwrap();
    fs::write(legacy_state.join("settings.json"), "legacy-settings").unwrap();
    fs::write(
        legacy_state.join("state/sessions/legacy.jsonl"),
        "legacy-session",
    )
    .unwrap();

    let internal = project_workspace_path(&app_data.0, &canonical_code_project);
    fs::create_dir_all(chaojizhiti_dir(&internal)).unwrap();
    fs::write(
        chaojizhiti_dir(&internal).join("settings.json"),
        "internal-settings",
    )
    .unwrap();

    let workspace = ensure_project_workspace(&app_data.0, &canonical_code_project).unwrap();

    assert!(workspace.initialized);
    assert_eq!(
        fs::read_to_string(chaojizhiti_dir(&workspace.path).join("settings.json")).unwrap(),
        "internal-settings"
    );
    assert_eq!(
        fs::read_to_string(chaojizhiti_dir(&workspace.path).join("state/sessions/legacy.jsonl"))
            .unwrap(),
        "legacy-session"
    );
    assert_eq!(
        fs::read_to_string(legacy_state.join("settings.json")).unwrap(),
        "legacy-settings"
    );
    assert_eq!(
        fs::read_to_string(legacy_state.join("state/sessions/legacy.jsonl")).unwrap(),
        "legacy-session"
    );
    assert!(!canonical_code_project.join(LEGACY_WORKSPACE_DIR).exists());
}

#[test]
fn historical_project_state_is_copied_without_renaming_or_deleting_the_source() {
    let app_data = TestProject::new();
    let code_project = TestProject::new();
    let canonical_code_project = fs::canonicalize(&code_project.0).unwrap();
    let historical = canonical_code_project.join(LEGACY_WORKSPACE_DIR);
    fs::create_dir_all(historical.join("state/sessions")).unwrap();
    fs::write(
        historical.join("state/sessions/historical.jsonl"),
        "historical-session",
    )
    .unwrap();

    let workspace = ensure_project_workspace(&app_data.0, &canonical_code_project).unwrap();

    assert!(workspace.initialized);
    assert_eq!(
        fs::read_to_string(
            chaojizhiti_dir(&workspace.path).join("state/sessions/historical.jsonl")
        )
        .unwrap(),
        "historical-session"
    );
    assert_eq!(
        fs::read_to_string(historical.join("state/sessions/historical.jsonl")).unwrap(),
        "historical-session"
    );
    assert!(!chaojizhiti_dir(&canonical_code_project).exists());
}

#[cfg(any(unix, windows))]
#[test]
fn legacy_code_project_state_rejects_nested_links_without_touching_source() {
    let app_data = TestProject::new();
    let code_project = TestProject::new();
    let outside = TestProject::new();
    let canonical_code_project = fs::canonicalize(&code_project.0).unwrap();
    let legacy_state = chaojizhiti_dir(&canonical_code_project);
    fs::create_dir_all(legacy_state.join("state")).unwrap();
    let sentinel = outside.0.join("sentinel.txt");
    fs::write(&sentinel, "untouched").unwrap();
    let linked = legacy_state.join("state/linked");
    let _link = create_test_directory_link(&linked, &outside.0);

    let result = ensure_project_workspace(&app_data.0, &canonical_code_project);

    assert!(result.is_err());
    assert_eq!(fs::read_to_string(sentinel).unwrap(), "untouched");
    assert!(legacy_state.exists());
    let internal = project_workspace_path(&app_data.0, &canonical_code_project);
    assert!(!chaojizhiti_dir(&internal).exists());
}

#[cfg(any(unix, windows))]
#[test]
fn app_created_legacy_project_alias_is_removed_without_deleting_its_target() {
    let app_data = TestProject::new();
    let code_project = TestProject::new();
    let canonical_code_project = fs::canonicalize(&code_project.0).unwrap();
    let current = chaojizhiti_dir(&canonical_code_project);
    fs::create_dir_all(current.join("state/sessions")).unwrap();
    fs::write(current.join("state/sessions/keep.jsonl"), "keep").unwrap();
    let alias = canonical_code_project.join(LEGACY_WORKSPACE_DIR);
    let _link = create_test_directory_link(&alias, &current);

    let workspace = ensure_project_workspace(&app_data.0, &canonical_code_project).unwrap();

    assert!(!alias.exists());
    assert_eq!(
        fs::read_to_string(current.join("state/sessions/keep.jsonl")).unwrap(),
        "keep"
    );
    assert_eq!(
        fs::read_to_string(chaojizhiti_dir(&workspace.path).join("state/sessions/keep.jsonl"))
            .unwrap(),
        "keep"
    );
}

#[test]
fn global_builtin_skills_restore_bundled_bytes_and_archive_tampering() {
    let global = TestProject::new();
    ensure_project_layout(&global.0).unwrap();

    initialize_global_builtin_skills(&global.0).unwrap();
    let skills = builtin_skill_summaries();
    assert_eq!(
        skills
            .iter()
            .map(|skill| skill.name.as_str())
            .collect::<Vec<_>>(),
        vec!["extract-and-save", "gui-shell"]
    );
    assert!(skills.iter().all(|skill| {
        let normalized = skill.content.to_ascii_lowercase();
        !normalized.contains("thclaws") && !normalized.contains(".thclaws")
    }));
    assert!(skills
        .iter()
        .find(|skill| skill.name == "gui-shell")
        .unwrap()
        .content
        .contains("window.chaojizhiti"));
    assert_eq!(
        global_skills_directory(&global.0),
        chaojizhiti_dir(&global.0).join("skills")
    );
    assert_eq!(
        global_runtime_home(&global.0),
        chaojizhiti_dir(&global.0).join("state/runtime-home")
    );

    let skills_root = global_skills_directory(&global.0);
    let edited = skills_root.join("extract-and-save/SKILL.md");
    fs::write(
        &edited,
        "---\nname: extract-and-save\ndescription: 用户自定义\n---\n不要覆盖我",
    )
    .unwrap();
    let custom = skills_root.join("project-only/SKILL.md");
    fs::create_dir_all(custom.parent().unwrap()).unwrap();
    fs::write(&custom, "---\nname: project-only\n---\nproject-only").unwrap();
    initialize_global_builtin_skills(&global.0).unwrap();

    assert_eq!(fs::read_to_string(&edited).unwrap(), skills[0].content);
    assert!(!skills_root.join("project-only").exists());
    let archives = chaojizhiti_dir(&global.0).join("state/archived-skills");
    let archived = fs::read_dir(archives)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .find(|entry| entry.join("project-only/SKILL.md").is_file())
        .expect("modified active Skills should be archived");
    assert_eq!(
        fs::read_to_string(archived.join("extract-and-save/SKILL.md")).unwrap(),
        "---\nname: extract-and-save\ndescription: 用户自定义\n---\n不要覆盖我"
    );
    assert_eq!(
        fs::read_to_string(archived.join("project-only/SKILL.md")).unwrap(),
        "---\nname: project-only\n---\nproject-only"
    );
}

#[test]
fn project_scoped_skills_are_ignored_by_the_builtin_catalog() {
    let global = TestProject::new();
    let project = TestProject::new();
    ensure_project_layout(&global.0).unwrap();
    ensure_project_layout(&project.0).unwrap();
    initialize_global_builtin_skills(&global.0).unwrap();

    let project_skills = chaojizhiti_dir(&project.0).join("skills");
    let project_shared = project_skills.join("shared/SKILL.md");
    let project_only = project_skills.join("project-only/SKILL.md");
    fs::create_dir_all(project_shared.parent().unwrap()).unwrap();
    fs::create_dir_all(project_only.parent().unwrap()).unwrap();
    fs::write(
        &project_shared,
        "---\nname: shared\ndescription: 项目版本\n---\nproject",
    )
    .unwrap();
    fs::write(
        &project_only,
        "---\nname: project-only\ndescription: 仅项目存在\n---\nproject-only",
    )
    .unwrap();

    let global_skills = global_skills_directory(&global.0);
    assert!(!global_skills.join("shared").exists());
    assert!(!global_skills.join("project-only").exists());
    assert_eq!(
        builtin_skill_summaries()
            .iter()
            .map(|skill| skill.name.as_str())
            .collect::<Vec<_>>(),
        vec!["extract-and-save", "gui-shell"]
    );
    assert!(project_skills.exists());
    ensure_project_layout(&project.0).unwrap();
    assert!(project_skills.exists());
}

#[cfg(any(unix, windows))]
struct TestLinkGuard(PathBuf);

#[cfg(windows)]
impl Drop for TestLinkGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir(&self.0);
    }
}

#[cfg(unix)]
impl Drop for TestLinkGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

#[cfg(windows)]
fn create_test_directory_link(link: &Path, target: &Path) -> TestLinkGuard {
    let status = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "New-Item -ItemType Junction -Path $env:GUANG_TEST_LINK -Target $env:GUANG_TEST_TARGET | Out-Null",
        ])
        .env("GUANG_TEST_LINK", link)
        .env("GUANG_TEST_TARGET", target)
        .creation_flags(0x08000000)
        .status()
        .expect("launch PowerShell to create test junction");
    assert!(status.success(), "create test junction: {status}");
    TestLinkGuard(link.to_path_buf())
}

#[cfg(unix)]
fn create_test_directory_link(link: &Path, target: &Path) -> TestLinkGuard {
    std::os::unix::fs::symlink(target, link).expect("create test directory symlink");
    TestLinkGuard(link.to_path_buf())
}

#[test]
fn legacy_workspace_is_migrated_to_chaojizhiti_without_losing_sessions() {
    let project = TestProject::new();
    let legacy_session = project
        .0
        .join(LEGACY_WORKSPACE_DIR)
        .join("state/sessions/session-1.jsonl");
    fs::create_dir_all(legacy_session.parent().unwrap()).unwrap();
    fs::write(&legacy_session, "{\"type\":\"user\"}\n").unwrap();

    ensure_project_layout(&project.0).unwrap();

    assert!(!project.0.join(LEGACY_WORKSPACE_DIR).exists());
    assert_eq!(
        fs::read_to_string(chaojizhiti_dir(&project.0).join("state/sessions/session-1.jsonl"))
            .unwrap(),
        "{\"type\":\"user\"}\n"
    );
}

#[test]
fn session_protection_restores_missing_history_and_respects_explicit_delete() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let session = session_directory(&project.0).join("sess-history.jsonl");
    fs::write(&session, "{\"type\":\"header\"}\n{\"role\":\"user\"}\n").unwrap();

    protect_project_sessions(&project.0).unwrap();
    let backup = session_backup_directory(&project.0).join("sess-history.jsonl");
    assert!(backup.is_file());

    fs::remove_file(&session).unwrap();
    protect_project_sessions(&project.0).unwrap();
    assert!(session.is_file());

    remove_session(&project.0, "sess-history").unwrap();
    protect_project_sessions(&project.0).unwrap();
    assert!(!session.exists());
    assert!(!backup.exists());
}

#[test]
fn project_settings_are_v2_sandboxed_and_secret_free() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    save_project_model(&project.0, "gpt-test").unwrap();
    let settings = read_settings(&project.0).unwrap();
    assert_eq!(settings["model"], "oai/gpt-test");
    assert_eq!(settings["workspaceVersion"], 2);
    assert_eq!(settings["permissions"], "ask");
    assert_eq!(settings["bash"]["sandbox"], "workspace");
    assert!(!settings.to_string().contains("api_key"));
}

#[test]
fn legacy_workspace_merge_adds_missing_files_without_overwriting_current_data() {
    let project = TestProject::new();
    let current = chaojizhiti_dir(&project.0);
    let legacy = project.0.join(LEGACY_WORKSPACE_DIR);
    fs::create_dir_all(current.join("state/sessions")).unwrap();
    fs::create_dir_all(legacy.join("state/sessions")).unwrap();
    fs::write(current.join("settings.json"), "current-settings").unwrap();
    fs::write(legacy.join("settings.json"), "legacy-settings").unwrap();
    fs::write(
        legacy.join("state/sessions/legacy-only.jsonl"),
        "legacy-session",
    )
    .unwrap();

    migrate_legacy_workspace(&project.0).unwrap();

    assert_eq!(
        fs::read_to_string(current.join("settings.json")).unwrap(),
        "current-settings"
    );
    assert_eq!(
        fs::read_to_string(current.join("state/sessions/legacy-only.jsonl")).unwrap(),
        "legacy-session"
    );
    assert!(!legacy.exists());
}

#[cfg(any(unix, windows))]
#[test]
fn legacy_workspace_rename_rejects_nested_links() {
    let project = TestProject::new();
    let outside = TestProject::new();
    let legacy = project.0.join(LEGACY_WORKSPACE_DIR);
    fs::create_dir_all(legacy.join("skills")).unwrap();
    let sentinel = outside.0.join("sentinel.txt");
    fs::write(&sentinel, "untouched").unwrap();
    let linked = legacy.join("skills/linked-skill");
    let _link = create_test_directory_link(&linked, &outside.0);

    let result = migrate_legacy_workspace(&project.0);

    assert!(result.is_err());
    assert_eq!(fs::read_to_string(sentinel).unwrap(), "untouched");
    assert!(!chaojizhiti_dir(&project.0).exists());
    assert!(legacy.exists());
}

#[test]
fn global_resource_sync_applies_global_mcp_and_preserves_runtime_data() {
    let global = TestProject::new();
    let project = TestProject::new();
    ensure_project_layout(&global.0).unwrap();
    ensure_project_layout(&project.0).unwrap();

    let global_root = chaojizhiti_dir(&global.0);
    let project_root = chaojizhiti_dir(&project.0);
    write_json(
        &global_root.join("settings.json"),
        &json!({"kms": {"active": ["global-docs"]}}),
    )
    .unwrap();
    write_json(
        &project_root.join("settings.json"),
        &json!({
            "workspaceVersion": 2,
            "model": "oai/project-model",
            "kms": {"active": ["project-docs"]}
        }),
    )
    .unwrap();
    let global_mcp = json!({
        "mcpServers": {"global": {"command": "global-command", "transport": "stdio"}},
        "disabledMcpServers": {}
    });
    let project_mcp = json!({
        "mcpServers": {"project": {"command": "project-command", "transport": "stdio"}},
        "disabledMcpServers": {}
    });
    write_json(&global_root.join("mcp.json"), &global_mcp).unwrap();
    write_json(&project_root.join("mcp.json"), &project_mcp).unwrap();
    let global_skill = global_root.join("skills/shared/SKILL.md");
    let project_skill = project_root.join("skills/shared/SKILL.md");
    fs::create_dir_all(global_skill.parent().unwrap()).unwrap();
    fs::create_dir_all(project_skill.parent().unwrap()).unwrap();
    fs::write(&global_skill, "---\nname: shared\n---\nglobal").unwrap();
    fs::write(&project_skill, "---\nname: shared\n---\nproject").unwrap();
    let session = project_root.join("state/sessions/keep.jsonl");
    let upload = project_root.join("state/uploads/keep.txt");
    fs::create_dir_all(session.parent().unwrap()).unwrap();
    fs::create_dir_all(upload.parent().unwrap()).unwrap();
    fs::write(&session, "session-data").unwrap();
    fs::write(&upload, "upload-data").unwrap();

    sync_global_resources_from_workspace(&global.0, &project.0).unwrap();

    let settings = read_settings(&project.0).unwrap();
    assert_eq!(settings["model"], "oai/project-model");
    assert_eq!(settings["kms"]["active"], json!(["global-docs"]));
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(
            &fs::read_to_string(project_root.join("mcp.json")).unwrap()
        )
        .unwrap(),
        global_mcp
    );
    assert_eq!(
        fs::read_to_string(project_skill).unwrap(),
        "---\nname: shared\n---\nproject"
    );
    assert_eq!(fs::read_to_string(session).unwrap(), "session-data");
    assert_eq!(fs::read_to_string(upload).unwrap(), "upload-data");
    let backup = project_root.join("project-resource-backup-v2");
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(
            &fs::read_to_string(backup.join("mcp.json")).unwrap()
        )
        .unwrap(),
        project_mcp
    );
    assert!(!backup.join("skills").exists());
}

#[test]
fn repeated_global_resource_sync_refreshes_private_copies_without_touching_code_project() {
    let app_data = TestProject::new();
    let code_project = TestProject::new();
    let global = TestProject::new();
    ensure_project_layout(&global.0).unwrap();
    let code_project = fs::canonicalize(&code_project.0).unwrap();
    let private_workspace = ensure_project_workspace(&app_data.0, &code_project)
        .unwrap()
        .path;
    let global_root = chaojizhiti_dir(&global.0);
    let private_root = chaojizhiti_dir(&private_workspace);
    let global_kms_page = global_root.join("state/kms/docs/pages/guide.md");
    fs::create_dir_all(global_kms_page.parent().unwrap()).unwrap();
    let system = prompt_definition("system").unwrap();

    write_json(
        &global_root.join("mcp.json"),
        &json!({
            "mcpServers": {"first": {"command": "first-command", "transport": "stdio"}},
            "disabledMcpServers": {}
        }),
    )
    .unwrap();
    fs::write(&global_kms_page, "first knowledge").unwrap();
    fs::write(
        prompt_template_path(&global.0, system),
        "first prompt for {{assistant_name}} and {{user_name}}",
    )
    .unwrap();
    write_json(
        &prompt_variables_path(&global.0),
        &json!({"assistantName": "第一助手", "userName": "第一用户"}),
    )
    .unwrap();
    sync_global_resources_from_workspace(&global.0, &private_workspace).unwrap();

    write_json(
        &global_root.join("mcp.json"),
        &json!({
            "mcpServers": {"second": {"command": "second-command", "transport": "stdio"}},
            "disabledMcpServers": {}
        }),
    )
    .unwrap();
    fs::write(&global_kms_page, "second knowledge").unwrap();
    fs::write(
        prompt_template_path(&global.0, system),
        "second prompt for {{assistant_name}} and {{user_name}}",
    )
    .unwrap();
    write_json(
        &prompt_variables_path(&global.0),
        &json!({"assistantName": "第二助手", "userName": "第二用户"}),
    )
    .unwrap();
    sync_global_resources_from_workspace(&global.0, &private_workspace).unwrap();

    let private_mcp: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(private_root.join("mcp.json")).unwrap()).unwrap();
    assert!(private_mcp["mcpServers"].get("first").is_none());
    assert_eq!(
        private_mcp["mcpServers"]["second"]["command"],
        "second-command"
    );
    assert_eq!(
        fs::read_to_string(private_root.join("state/kms/docs/pages/guide.md")).unwrap(),
        "second knowledge"
    );
    let private_variables = read_prompt_variables(&private_workspace).unwrap();
    assert_eq!(private_variables.assistant_name, "第二助手");
    assert_eq!(private_variables.user_name, "第二用户");
    let compiled_system = fs::read_to_string(prompt_path(&private_workspace, system)).unwrap();
    assert!(compiled_system.contains("second prompt for 第二助手 and 第二用户"));
    assert!(!code_project.join(".chaojizhiti").exists());
    assert!(!code_project.join(".thclaws").exists());
}

#[test]
fn initial_global_prompt_variables_preserve_project_names_and_sync_them() {
    let global = TestProject::new();
    let source_project = TestProject::new();
    let target_project = TestProject::new();
    ensure_project_layout(&global.0).unwrap();
    ensure_project_layout(&source_project.0).unwrap();
    ensure_project_layout(&target_project.0).unwrap();
    write_json(
        &prompt_variables_path(&source_project.0),
        &json!({
            "assistantName": "项目自定义助手",
            "userName": "项目自定义用户"
        }),
    )
    .unwrap();

    initialize_global_prompt_variables(&global.0, &source_project.0).unwrap();

    let global_variables = read_prompt_variables(&global.0).unwrap();
    assert_eq!(global_variables.assistant_name, "项目自定义助手");
    assert_eq!(global_variables.user_name, "项目自定义用户");

    sync_global_resources_from_workspace(&global.0, &target_project.0).unwrap();

    let target_variables = read_prompt_variables(&target_project.0).unwrap();
    assert_eq!(target_variables.assistant_name, "项目自定义助手");
    assert_eq!(target_variables.user_name, "项目自定义用户");
}

#[test]
fn missing_global_workspace_root_is_created_on_first_use() {
    let app_data = TestProject::new();
    let expected = app_data.0.join("chaojizhiti-global");
    assert!(!expected.exists());

    let global = ensure_global_workspace_root(&app_data.0).unwrap();

    assert_eq!(global, fs::canonicalize(expected).unwrap());
    assert!(chaojizhiti_dir(&global).is_dir());
    assert!(chaojizhiti_dir(&global).join(".gitignore").is_file());
}

#[test]
fn managed_targets_must_be_lexically_inside_the_workspace() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let workspace = chaojizhiti_dir(&project.0);
    let outside = project.0.join("outside.md");
    let traversal = workspace.join("state/kms/../../../outside.md");
    let missing_inside = workspace.join("state/kms/new-docs/pages/guide.md");

    assert!(validate_managed_target(&project.0, &outside, true).is_err());
    assert!(validate_managed_target(&project.0, &traversal, true).is_err());
    assert!(validate_managed_target(&project.0, &missing_inside, true).is_ok());
    assert!(validate_managed_target(&project.0, &missing_inside, false).is_err());
}

#[cfg(windows)]
#[test]
fn project_layout_rejects_workspace_root_junction_without_writing_outside() {
    let project = TestProject::new();
    let outside = TestProject::new();
    let sentinel = outside.0.join("sentinel.txt");
    fs::write(&sentinel, "untouched").unwrap();
    let workspace = chaojizhiti_dir(&project.0);
    let _link = create_test_directory_link(&workspace, &outside.0);

    let result = ensure_project_layout(&project.0);

    assert!(result.is_err());
    assert_eq!(fs::read_to_string(sentinel).unwrap(), "untouched");
    assert!(!outside.0.join("agents").exists());
    assert!(!outside.0.join("state").exists());
    assert!(!outside.0.join(".gitignore").exists());
}

#[cfg(windows)]
#[test]
fn project_layout_rejects_managed_ancestor_junction_without_writing_outside() {
    let project = TestProject::new();
    let outside = TestProject::new();
    let sentinel = outside.0.join("sentinel.txt");
    fs::write(&sentinel, "untouched").unwrap();
    let workspace = chaojizhiti_dir(&project.0);
    fs::create_dir(&workspace).unwrap();
    let state = workspace.join("state");
    let _link = create_test_directory_link(&state, &outside.0);

    let result = ensure_project_layout(&project.0);

    assert!(result.is_err());
    assert_eq!(fs::read_to_string(sentinel).unwrap(), "untouched");
    assert!(!outside.0.join("sessions").exists());
    assert!(!outside.0.join("kms").exists());
    assert!(!outside.0.join("uploads").exists());
    assert!(!outside.0.join("runtime-home").exists());
}

#[cfg(unix)]
#[test]
fn project_layout_rejects_workspace_root_symlink_without_writing_outside() {
    let project = TestProject::new();
    let outside = TestProject::new();
    let sentinel = outside.0.join("sentinel.txt");
    fs::write(&sentinel, "untouched").unwrap();
    let workspace = chaojizhiti_dir(&project.0);
    let _link = create_test_directory_link(&workspace, &outside.0);

    let result = ensure_project_layout(&project.0);

    assert!(result.is_err());
    assert_eq!(fs::read_to_string(sentinel).unwrap(), "untouched");
    assert!(!outside.0.join("agents").exists());
    assert!(!outside.0.join("state").exists());
    assert!(!outside.0.join(".gitignore").exists());
}

#[cfg(unix)]
#[test]
fn project_layout_rejects_managed_ancestor_symlink_without_writing_outside() {
    let project = TestProject::new();
    let outside = TestProject::new();
    let sentinel = outside.0.join("sentinel.txt");
    fs::write(&sentinel, "untouched").unwrap();
    let workspace = chaojizhiti_dir(&project.0);
    fs::create_dir(&workspace).unwrap();
    let state = workspace.join("state");
    let _link = create_test_directory_link(&state, &outside.0);

    let result = ensure_project_layout(&project.0);

    assert!(result.is_err());
    assert_eq!(fs::read_to_string(sentinel).unwrap(), "untouched");
    assert!(!outside.0.join("sessions").exists());
    assert!(!outside.0.join("kms").exists());
    assert!(!outside.0.join("uploads").exists());
    assert!(!outside.0.join("runtime-home").exists());
}

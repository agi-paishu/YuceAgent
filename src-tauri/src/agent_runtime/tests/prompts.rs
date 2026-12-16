use std::{fs, path::Path};

#[cfg(any(unix, windows))]
use std::path::PathBuf;
#[cfg(windows)]
use std::{os::windows::process::CommandExt, process::Command};

use super::{
    super::{
        prompt_store::{
            compile_prompt, prompt_base_content, prompt_default_content, prompt_definition,
            prompt_info, prompt_path, prompt_source_content, prompt_template_path,
            prompt_variables_path, read_prompt_variables, render_prompt_content,
            save_prompt_variables, unresolved_prompt_variables, DEFAULT_ASSISTANT_NAME,
            DEFAULT_USER_NAME, LEGACY_BUILTIN_PROMPT_HASHES, PROMPT_DEFINITIONS,
        },
        types::AgentPromptVariablesInfo,
        workspace::{chaojizhiti_dir, ensure_project_layout},
    },
    TestProject,
};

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
fn prompt_info_returns_editable_builtin_prompt_until_project_override_exists() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();

    let system = prompt_definition("system").unwrap();
    let variables = read_prompt_variables(&project.0).unwrap();
    let builtin = prompt_info(&project.0, system, &variables).unwrap();
    assert!(builtin.uses_builtin);
    assert_eq!(builtin.content, builtin.default_content);
    assert!(builtin.content.starts_with("你是 {{assistant_name}}"));

    fs::write(
        chaojizhiti_dir(&project.0).join("prompt/system.md"),
        "Project system prompt",
    )
    .unwrap();
    let overridden = prompt_info(&project.0, system, &variables).unwrap();
    assert!(!overridden.uses_builtin);
    assert_eq!(overridden.content, "Project system prompt");
    assert!(overridden
        .default_content
        .starts_with("你是 {{assistant_name}}"));
}

#[test]
fn project_prompt_names_render_without_touching_upstream_runtime_fields() {
    let variables = AgentPromptVariablesInfo {
        assistant_name: "测试助手".into(),
        user_name: "测试用户".into(),
        path: String::new(),
    };
    let rendered = render_prompt_content(
        "I am {{assistant_name}}. Address {{user_name}}. Runtime: {agent_name}.",
        &variables,
    );
    assert_eq!(
        rendered,
        "I am 测试助手. Address 测试用户. Runtime: {agent_name}."
    );
    assert!(unresolved_prompt_variables(&rendered).is_empty());
}

#[test]
fn every_builtin_prompt_uses_the_shared_project_naming_fields() {
    let variables = AgentPromptVariablesInfo {
        assistant_name: "测试助手".into(),
        user_name: "测试用户".into(),
        path: String::new(),
    };
    for definition in PROMPT_DEFINITIONS {
        let source = prompt_default_content(definition);
        assert!(source.contains("{{assistant_name}}"), "{}", definition.name);
        assert!(source.contains("{{user_name}}"), "{}", definition.name);
        let rendered = render_prompt_content(&source, &variables);
        assert!(rendered.contains("测试助手"), "{}", definition.name);
        assert!(rendered.contains("测试用户"), "{}", definition.name);
        assert!(
            !rendered.contains("{{assistant_name}}"),
            "{}",
            definition.name
        );
        assert!(!rendered.contains("{{user_name}}"), "{}", definition.name);
    }
}

#[test]
fn every_builtin_prompt_has_a_legacy_migration_fingerprint() {
    assert!(LEGACY_BUILTIN_PROMPT_HASHES.len() >= PROMPT_DEFINITIONS.len());
    for definition in PROMPT_DEFINITIONS {
        let matches = LEGACY_BUILTIN_PROMPT_HASHES
            .iter()
            .filter(|(name, hash)| {
                *name == definition.name
                    && hash.len() == 64
                    && hash.chars().all(|character| character.is_ascii_hexdigit())
            })
            .count();
        assert!(matches >= 1, "{}", definition.name);
    }
}

#[test]
fn hidden_runtime_path_defaults_have_safe_migration_fingerprints() {
    for (name, hash) in [
        (
            "system",
            "2b094b9acc0d720b980d0671a5c3cf2fdb0f246875904761d4a404c97cf12e57",
        ),
        (
            "agent_team",
            "ca04d799ea5d68803096b02a67dc3ecef96ede0231dd0399c58196dc83e09d5d",
        ),
        (
            "dream",
            "9407b030953360fa8100410fc9ab82327d3d3457aa8917dcf4268f88fc1e6c45",
        ),
        (
            "kms-maintain",
            "8e00b05987acd6bcc3c05875b2a6de1e6fd6df97326ef6b4071b2671830555fc",
        ),
    ] {
        assert!(
            LEGACY_BUILTIN_PROMPT_HASHES.contains(&(name, hash)),
            "{name}"
        );
    }
}

#[test]
fn builtin_prompts_never_direct_agents_to_project_runtime_directories() {
    for definition in PROMPT_DEFINITIONS {
        let content = prompt_base_content(definition);
        assert!(!content.contains(".thclaws"), "{}", definition.name);
        assert!(!content.contains(".chaojizhiti"), "{}", definition.name);
    }
}

#[test]
fn legacy_builtin_templates_upgrade_to_shared_naming_fields() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let workflow = prompt_definition("workflow_author").unwrap();
    fs::write(
        prompt_template_path(&project.0, workflow),
        prompt_base_content(workflow),
    )
    .unwrap();

    let upgraded = prompt_source_content(&project.0, workflow).unwrap();
    assert!(upgraded.contains("{{assistant_name}}"));
    assert!(upgraded.contains("{{user_name}}"));
    assert!(upgraded.contains("globalThis[String.fromCharCode(116, 104, 99, 108, 97, 119, 115)]"));
    assert!(!upgraded.to_ascii_lowercase().contains("thclaws"));
    assert_eq!(
        fs::read_to_string(prompt_template_path(&project.0, workflow)).unwrap(),
        upgraded
    );
}

#[test]
fn project_naming_defaults_are_usable_and_saved_names_cannot_be_empty() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let defaults = read_prompt_variables(&project.0).unwrap();
    assert_eq!(defaults.assistant_name, DEFAULT_ASSISTANT_NAME);
    assert_eq!(defaults.user_name, DEFAULT_USER_NAME);
    assert!(save_prompt_variables(&project.0, "", "用户").is_err());
    assert!(save_prompt_variables(&project.0, "AI 助手", "").is_err());
}

#[test]
fn project_prompt_names_are_injected_into_system_and_keep_source_template() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let system = prompt_definition("system").unwrap();
    let source = "Base system prompt";
    let variables = AgentPromptVariablesInfo {
        assistant_name: "测试助手".into(),
        user_name: "测试用户".into(),
        path: prompt_variables_path(&project.0)
            .to_string_lossy()
            .to_string(),
    };
    fs::write(prompt_template_path(&project.0, system), source).unwrap();
    let rendered = compile_prompt(&project.0, system, source, &variables).unwrap();

    assert_eq!(
        fs::read_to_string(prompt_template_path(&project.0, system)).unwrap(),
        source
    );
    assert!(rendered.contains("你在当前项目中的名称是：测试助手。"));
    assert!(rendered.contains("始终将用户称呼为：测试用户。"));
    assert_eq!(
        fs::read_to_string(prompt_path(&project.0, system)).unwrap(),
        rendered
    );
}

#[test]
fn saving_project_prompt_names_migrates_and_recompiles_existing_overrides() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let translator = prompt_definition("translator").unwrap();
    let legacy = "---\nname: translator\n---\n\n{{assistant_name}} serves {{user_name}}.";
    fs::write(prompt_path(&project.0, translator), legacy).unwrap();

    let first = save_prompt_variables(&project.0, "测试助手", "测试用户").unwrap();
    assert_eq!(first.assistant_name, "测试助手");
    assert_eq!(
        fs::read_to_string(prompt_template_path(&project.0, translator)).unwrap(),
        legacy
    );
    assert!(fs::read_to_string(prompt_path(&project.0, translator))
        .unwrap()
        .contains("测试助手 serves 测试用户"));
    assert!(fs::read_to_string(prompt_path(
        &project.0,
        prompt_definition("system").unwrap()
    ))
    .unwrap()
    .contains("你正在为 测试用户 工作。"));

    save_prompt_variables(&project.0, "第二测试助手", "第二测试用户").unwrap();
    assert_eq!(
        fs::read_to_string(prompt_template_path(&project.0, translator)).unwrap(),
        legacy
    );
    assert!(fs::read_to_string(prompt_path(&project.0, translator))
        .unwrap()
        .contains("第二测试助手 serves 第二测试用户"));
    assert_eq!(
        read_prompt_variables(&project.0).unwrap().user_name,
        "第二测试用户"
    );
}

#[test]
fn unresolved_project_prompt_names_are_reported() {
    let unresolved = unresolved_prompt_variables(
        "Hello {{assistant_name}}, {{ missing_value }} and {agent_name}",
    );
    assert_eq!(unresolved, vec!["assistant_name", "missing_value"]);
}

#[test]
fn prompt_catalog_exposes_runtime_templates_and_builtin_agents() {
    assert_eq!(PROMPT_DEFINITIONS.len(), 15);
    assert_eq!(
        prompt_path(
            Path::new("project"),
            prompt_definition("compaction").unwrap()
        ),
        Path::new("project/.chaojizhiti/prompt/compaction.md")
    );
    assert_eq!(
        prompt_path(
            Path::new("project"),
            prompt_definition("translator").unwrap()
        ),
        Path::new("project/.chaojizhiti/agents/translator.md")
    );
    assert_eq!(
        prompt_template_path(
            Path::new("project"),
            prompt_definition("translator").unwrap()
        ),
        Path::new("project/.chaojizhiti/prompt-templates/translator.md")
    );
    assert!(prompt_definition("kms_html").is_err());
}

#[test]
fn user_edited_prompt_template_is_not_overwritten_by_builtin_migration() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let workflow = prompt_definition("workflow_author").unwrap();
    let custom = "用户自定义模板：{{assistant_name}} 服务 {{user_name}}。";
    let template = prompt_template_path(&project.0, workflow);
    fs::write(&template, custom).unwrap();

    let loaded = prompt_source_content(&project.0, workflow).unwrap();

    assert_eq!(loaded, custom);
    assert_eq!(fs::read_to_string(template).unwrap(), custom);
}

#[cfg(any(unix, windows))]
#[test]
fn prompt_source_rejects_a_linked_template_directory_without_reading_outside() {
    let project = TestProject::new();
    let outside = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let templates = chaojizhiti_dir(&project.0).join("prompt-templates");
    fs::remove_dir(&templates).unwrap();
    let sentinel = outside.0.join("system.md");
    fs::write(&sentinel, "outside prompt").unwrap();
    let _link = create_test_directory_link(&templates, &outside.0);

    let error =
        prompt_source_content(&project.0, prompt_definition("system").unwrap()).unwrap_err();

    assert!(error.contains("符号链接或重解析点"));
    assert_eq!(fs::read_to_string(sentinel).unwrap(), "outside prompt");
}

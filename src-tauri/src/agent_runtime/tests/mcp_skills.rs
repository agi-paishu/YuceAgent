use std::collections::{BTreeMap, BTreeSet};

use serde_json::json;

use super::{
    super::{
        credential_store::{load_secret_env, write_secret_names},
        global_resources::BUILTIN_SKILLS,
        mcp::{
            interpolate_mcp_secret, read_mcp_config, resolved_mcp_process_env, validate_mcp_config,
            write_mcp_config,
        },
        secrets::{validate_env_name, validate_secret_env_name},
        skills::{builtin_skill_summaries, find_skill_roots, sync_managed_skills},
        workspace::{chaojizhiti_dir, ensure_project_layout},
    },
    TestProject,
};

#[test]
fn mcp_http_requires_explicit_transport() {
    assert!(validate_mcp_config(&json!({
        "mcpServers": {"remote": {"url": "https://example.test/mcp"}}
    }))
    .is_err());
    assert!(validate_mcp_config(&json!({
        "mcpServers": {"remote": {"transport": "http", "url": "https://example.test/mcp"}}
    }))
    .is_ok());
}

#[test]
fn mcp_config_rejects_conflicting_endpoints_and_invalid_field_types() {
    assert!(validate_mcp_config(&json!({
        "mcpServers": {"mixed": {
            "transport": "http",
            "url": "https://example.test/mcp",
            "command": "test-command"
        }}
    }))
    .is_err());
    assert!(validate_mcp_config(&json!({
        "mcpServers": {"stdio": {"command": "test-command", "args": ["ok", 1]}}
    }))
    .is_err());
    assert!(validate_mcp_config(&json!({
        "mcpServers": {"stdio": {"command": "test-command", "env": {"TOKEN": 1}}}
    }))
    .is_err());
    assert!(validate_mcp_config(&json!({
        "mcpServers": {"stdio": {"command": "test-command", "url": 123}}
    }))
    .is_err());
    assert!(validate_mcp_config(&json!({
        "mcpServers": {"remote": {
            "transport": "http",
            "url": "https://example.test/mcp",
            "command": 123
        }}
    }))
    .is_err());
    assert!(validate_mcp_config(&json!({
        "mcpServers": {"remote": {
            "transport": "http",
            "url": "file:///tmp/mcp"
        }}
    }))
    .is_err());
    assert!(validate_mcp_config(&json!({
        "mcpServers": {"remote": {
            "transport": "http",
            "url": "https://example.test/mcp",
            "headers": {"Authorization": false}
        }}
    }))
    .is_err());
    for invalid_name in ["BAD-NAME", "BAD NAME", "BAD=NAME"] {
        let mut config = json!({
            "mcpServers": {"stdio": {
                "command": "test-command",
                "env": {}
            }}
        });
        config["mcpServers"]["stdio"]["env"][invalid_name] = json!("value");
        assert!(validate_mcp_config(&config).is_err());
    }
}

#[test]
fn mcp_secret_interpolation_only_replaces_known_valid_placeholders() {
    let secrets = BTreeMap::from([("TEST_TOKEN".to_string(), "secret-value".to_string())]);
    let (host_env_name, host_env_value) = std::env::vars_os()
        .filter_map(|(name, value)| Some((name.into_string().ok()?, value.into_string().ok()?)))
        .find(|(name, value)| {
            validate_env_name(name).is_ok()
                && !secrets.contains_key(name)
                && value != &format!("${{{name}}}")
        })
        .expect("cargo test process should expose at least one valid host environment variable");
    let input = format!(
        "Bearer ${{TEST_TOKEN}}; host=${{{host_env_name}}}; unknown=${{__GUANG_AGENT_TEST_UNKNOWN_842AC__}}; bad=${{1BAD}}"
    );
    let rendered = interpolate_mcp_secret(&input, &secrets);
    assert_eq!(
        rendered,
        format!(
            "Bearer secret-value; host=${{{host_env_name}}}; unknown=${{__GUANG_AGENT_TEST_UNKNOWN_842AC__}}; bad=${{1BAD}}"
        )
    );
    assert_ne!(host_env_value, format!("${{{host_env_name}}}"));
    assert!(validate_env_name("TEST_TOKEN_2").is_ok());
    assert!(validate_env_name("2TEST_TOKEN").is_err());
    assert!(validate_env_name("TEST-TOKEN").is_err());
    assert!(validate_env_name("TEST TOKEN").is_err());
    assert!(validate_secret_env_name("MCP_TOKEN").is_ok());
    assert!(validate_secret_env_name("OPENAI_COMPAT_API_KEY").is_err());
    assert!(validate_secret_env_name("chaojizhiti_config").is_err());
    assert!(validate_secret_env_name("chaojizhiti_model_catalog").is_err());
}

#[test]
fn model_catalog_environment_is_rejected_from_persisted_secret_names() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    write_secret_names(
        &project.0,
        &BTreeSet::from(["CHAOJIZHITI_MODEL_CATALOG".to_string()]),
    )
    .unwrap();

    let error = load_secret_env(&project.0).err().unwrap();

    assert!(error.contains("不允许覆盖超级智体运行参数"));
}

#[test]
fn mcp_process_env_only_contains_explicitly_configured_variables() {
    let secrets = BTreeMap::from([
        ("USED_SECRET".to_string(), "used-value".to_string()),
        ("UNUSED_SECRET".to_string(), "must-not-leak".to_string()),
    ]);
    let server = json!({
        "command": "test-command",
        "env": {"MCP_TOKEN": "${USED_SECRET}"}
    });
    let resolved = resolved_mcp_process_env(server.as_object().unwrap(), &secrets).unwrap();

    assert_eq!(resolved.len(), 1);
    assert_eq!(
        resolved.get("MCP_TOKEN").map(String::as_str),
        Some("used-value")
    );
    assert!(!resolved.contains_key("UNUSED_SECRET"));
}

#[test]
fn mcp_config_store_round_trips_values_without_cross_writes() {
    let project_a = TestProject::new();
    let project_b = TestProject::new();
    ensure_project_layout(&project_a.0).unwrap();
    ensure_project_layout(&project_b.0).unwrap();
    let config_a = json!({
        "mcpServers": {"project-a": {"command": "command-a", "transport": "stdio"}},
        "disabledMcpServers": {}
    });
    let config_b = json!({
        "mcpServers": {"project-b": {"command": "command-b", "transport": "stdio"}},
        "disabledMcpServers": {}
    });

    write_mcp_config(&project_a.0, &config_a).unwrap();
    write_mcp_config(&project_b.0, &config_b).unwrap();

    assert_eq!(read_mcp_config(&project_a.0).unwrap(), config_a);
    assert_eq!(read_mcp_config(&project_b.0).unwrap(), config_b);
    assert!(chaojizhiti_dir(&project_a.0).join("mcp.json").is_file());
}

#[test]
fn builtin_skill_listing_keeps_compile_time_catalog_metadata() {
    let skills = builtin_skill_summaries();

    assert_eq!(
        skills
            .iter()
            .map(|skill| skill.name.as_str())
            .collect::<Vec<_>>(),
        vec!["extract-and-save", "gui-shell"]
    );
    assert!(skills.iter().all(|skill| skill.enabled));
    assert!(skills.iter().all(|skill| skill.source == "builtin"));
    assert!(skills.iter().all(|skill| !skill.editable));
    assert!(skills.iter().all(|skill| skill.valid));
    assert!(skills
        .iter()
        .all(|skill| skill.path == format!("builtin://skills/{}/SKILL.md", skill.name)));
    for (summary, definition) in skills.iter().zip(BUILTIN_SKILLS) {
        assert_eq!(summary.name, definition.name);
        assert_eq!(summary.content, definition.content);
    }
}

#[test]
fn managed_skill_sync_includes_enabled_custom_skills_only() {
    let global = TestProject::new();
    ensure_project_layout(&global.0).unwrap();
    let custom_root = chaojizhiti_dir(&global.0).join("user-skills");
    let enabled = custom_root.join("custom-enabled");
    let disabled = custom_root.join("custom-disabled");
    std::fs::create_dir_all(&enabled).unwrap();
    std::fs::create_dir_all(&disabled).unwrap();
    std::fs::write(
        enabled.join("SKILL.md"),
        "---\nname: custom-enabled\ndescription: enabled\n---\nbody",
    )
    .unwrap();
    std::fs::write(
        enabled.join(".skill.json"),
        serde_json::to_string(&json!({
            "schema": "chaojizhiti.user-skill/v1",
            "name": "custom-enabled",
            "enabled": true,
            "source": "manual",
            "installedAt": "2026-07-25T00:00:00Z",
            "updatedAt": "2026-07-25T00:00:00Z"
        }))
        .unwrap(),
    )
    .unwrap();
    std::fs::write(
        disabled.join("SKILL.md"),
        "---\nname: custom-disabled\ndescription: disabled\n---\nbody",
    )
    .unwrap();
    std::fs::write(
        disabled.join(".skill.json"),
        serde_json::to_string(&json!({
            "schema": "chaojizhiti.user-skill/v1",
            "name": "custom-disabled",
            "enabled": false,
            "source": "manual",
            "installedAt": "2026-07-25T00:00:00Z",
            "updatedAt": "2026-07-25T00:00:00Z"
        }))
        .unwrap(),
    )
    .unwrap();

    let (managed, allowed) = sync_managed_skills(&global.0).unwrap();

    assert!(allowed.contains("extract-and-save"));
    assert!(allowed.contains("gui-shell"));
    assert!(allowed.contains("custom-enabled"));
    assert!(!allowed.contains("custom-disabled"));
    assert!(managed.join("custom-enabled/SKILL.md").is_file());
    assert!(!managed.join("custom-disabled/SKILL.md").exists());
}

#[test]
fn skill_import_root_discovery_accepts_multi_skill_directory() {
    let source = TestProject::new();
    let root = source.0.join(".chaojizhiti").join("skills");
    for name in ["alpha-skill", "beta-skill"] {
        let directory = root.join(name);
        std::fs::create_dir_all(&directory).unwrap();
        std::fs::write(
            directory.join("SKILL.md"),
            format!("---\nname: {name}\ndescription: test\n---\nbody"),
        )
        .unwrap();
    }
    std::fs::write(root.join("README.md"), "not a skill").unwrap();

    let roots = find_skill_roots(&root).unwrap();
    let names = roots
        .iter()
        .map(|path| path.file_name().unwrap().to_string_lossy().to_string())
        .collect::<Vec<_>>();

    assert_eq!(names, vec!["alpha-skill", "beta-skill"]);
}

#[test]
fn global_user_skill_folder_is_registered_on_runtime_sync() {
    let global = TestProject::new();
    ensure_project_layout(&global.0).unwrap();
    let custom_root = chaojizhiti_dir(&global.0).join("user-skills");
    let skill = custom_root.join("folder-installed");
    std::fs::create_dir_all(&skill).unwrap();
    std::fs::write(
        skill.join("SKILL.md"),
        "---\nname: folder-installed\ndescription: installed by folder copy\n---\nbody",
    )
    .unwrap();
    assert!(!skill.join(".skill.json").exists());

    let (managed, allowed) = sync_managed_skills(&global.0).unwrap();

    assert!(skill.join(".skill.json").is_file());
    assert!(allowed.contains("folder-installed"));
    assert!(managed.join("folder-installed/SKILL.md").is_file());
}

use super::super::support::{
    copy_if_exists, copy_tree, read_text_file, replace_directory, safe_filename,
    user_visible_path_text, validate_relative_path, validate_segment, write_json, write_text_file,
};
use super::TestProject;
use serde_json::json;
use std::fs;

#[test]
fn user_visible_paths_hide_windows_verbatim_prefixes() {
    assert_eq!(
        user_visible_path_text(r"\\?\F:\111\.chaojizhiti\prompt\system.md"),
        r"F:\111\.chaojizhiti\prompt\system.md"
    );
    assert_eq!(
        user_visible_path_text(r"\\?\UNC\server\share\project"),
        r"\\server\share\project"
    );
    assert_eq!(
        user_visible_path_text("/Users/demo/project"),
        "/Users/demo/project"
    );
}

#[test]
fn project_relative_paths_reject_traversal() {
    assert!(validate_relative_path("../outside.md", "page").is_err());
    assert!(validate_relative_path("safe/page.md", "page").is_ok());
}

#[test]
fn project_paths_and_segments_reject_absolute_and_control_characters() {
    let absolute = std::path::Path::new(&std::path::MAIN_SEPARATOR.to_string())
        .join("outside.md")
        .to_string_lossy()
        .to_string();
    assert!(validate_relative_path(&absolute, "page").is_err());
    assert!(validate_segment("unsafe\nname", "entry").is_err());
    assert!(validate_segment("safe-name", "entry").is_ok());
}

#[test]
fn project_relative_paths_reject_unsafe_characters_in_every_component() {
    for path in [
        "safe/page:stream.md",
        "safe/page<draft>.md",
        "safe/page>draft.md",
        "safe/page\"draft.md",
        "safe/page|draft.md",
        "safe/page?draft.md",
        "safe/page*draft.md",
        "safe/page\ndraft.md",
        "safe/page\tdraft.md",
    ] {
        assert!(
            validate_relative_path(path, "page").is_err(),
            "unsafe relative path was accepted: {path:?}"
        );
    }
    assert!(validate_relative_path("safe/nested/page.md", "page").is_ok());
}

#[cfg(not(windows))]
#[test]
fn project_relative_paths_reject_windows_backslash_inside_unix_components() {
    assert!(validate_relative_path(r"safe\page.md", "page").is_err());
}

#[test]
fn attachment_filenames_drop_parent_paths_and_replace_unsafe_characters() {
    let name = safe_filename("../unsafe<name>\n.txt");
    assert_eq!(name, "unsafe_name__.txt");
    assert!(!name.contains('/'));
    assert!(!name.contains('<'));
    assert!(!name.contains('>'));
    assert!(!name.contains('\n'));
}

#[test]
fn write_json_ignores_the_legacy_fixed_temp_leaf() {
    let project = TestProject::new();
    let outside = TestProject::new();
    let target = project.0.join("settings.json");
    let legacy_temp = target.with_extension("json.tmp");
    let sentinel = outside.0.join("sentinel.txt");
    fs::write(&sentinel, "do-not-touch").expect("write sentinel");
    fs::hard_link(&sentinel, &legacy_temp).expect("prepare legacy fixed temporary leaf");

    write_json(&target, &json!({ "safe": true })).expect("write json safely");

    assert_eq!(
        fs::read_to_string(&sentinel).expect("read sentinel"),
        "do-not-touch"
    );
    assert_eq!(
        fs::read_to_string(&legacy_temp).expect("read legacy temp"),
        "do-not-touch"
    );
    let saved: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(&target).expect("read saved json"))
            .expect("parse saved json");
    assert_eq!(saved, json!({ "safe": true }));
}

#[cfg(unix)]
#[test]
fn support_io_rejects_unix_symlinks_without_touching_their_targets() {
    use std::os::unix::fs::symlink;

    let project = TestProject::new();
    let outside = TestProject::new();
    let source = project.0.join("source");
    fs::create_dir_all(&source).expect("create source");
    fs::write(source.join("source.txt"), "source").expect("write source");

    let outside_dir = outside.0.join("outside");
    fs::create_dir_all(&outside_dir).expect("create outside directory");
    let sentinel = outside_dir.join("sentinel.txt");
    fs::write(&sentinel, "do-not-touch").expect("write sentinel");

    let source_link = project.0.join("source-link");
    let target_link = project.0.join("target-link");
    let json_link = project.0.join("settings.json");
    symlink(&outside_dir, &source_link).expect("create source symlink");
    symlink(&outside_dir, &target_link).expect("create target symlink");
    symlink(&sentinel, &json_link).expect("create json symlink");

    let copy_source_result = copy_if_exists(&source_link, &project.0.join("copy"));
    let copy_missing_target_result = copy_if_exists(&project.0.join("missing"), &target_link);
    let copy_target_result = copy_tree(&source, &target_link);
    let replace_target_result = replace_directory(&source, &target_link);
    let write_target_result = write_json(&json_link, &json!({ "unsafe": true }));
    let read_text_result = read_text_file(&json_link);
    let write_text_result = write_text_file(&json_link, "unsafe");
    let sentinel_after = fs::read_to_string(&sentinel).expect("read sentinel");

    fs::remove_file(&source_link).expect("remove source symlink");
    fs::remove_file(&target_link).expect("remove target symlink");
    fs::remove_file(&json_link).expect("remove json symlink");

    assert!(copy_source_result.is_err());
    assert!(copy_missing_target_result.is_err());
    assert!(copy_target_result.is_err());
    assert!(replace_target_result.is_err());
    assert!(write_target_result.is_err());
    assert!(read_text_result.is_err());
    assert!(write_text_result.is_err());
    assert_eq!(sentinel_after, "do-not-touch");
}

#[cfg(windows)]
#[test]
fn support_io_rejects_windows_junctions_without_deleting_their_targets() {
    use std::process::Command;

    let project = TestProject::new();
    let outside = TestProject::new();
    let source = project.0.join("source");
    fs::create_dir_all(&source).expect("create source");
    fs::write(source.join("source.txt"), "source").expect("write source");

    let outside_dir = outside.0.join("outside");
    fs::create_dir_all(&outside_dir).expect("create outside directory");
    let sentinel = outside_dir.join("sentinel.txt");
    fs::write(&sentinel, "do-not-touch").expect("write sentinel");

    let junction = project.0.join("junction");
    let output = Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(&junction)
        .arg(&outside_dir)
        .output()
        .expect("run mklink");
    assert!(
        output.status.success(),
        "create junction: {}",
        String::from_utf8_lossy(&output.stderr)
    );

    let copy_source_result = copy_if_exists(&junction, &project.0.join("copy"));
    let copy_missing_target_result = copy_if_exists(&project.0.join("missing"), &junction);
    let copy_target_result = copy_tree(&source, &junction);
    let replace_target_result = replace_directory(&source, &junction);
    let write_target_result = write_json(&junction, &json!({ "unsafe": true }));
    let read_text_result = read_text_file(&junction);
    let write_text_result = write_text_file(&junction, "unsafe");
    let sentinel_after = fs::read_to_string(&sentinel).expect("read sentinel");

    fs::remove_dir(&junction).expect("remove junction without following it");

    assert!(copy_source_result.is_err());
    assert!(copy_missing_target_result.is_err());
    assert!(copy_target_result.is_err());
    assert!(replace_target_result.is_err());
    assert!(write_target_result.is_err());
    assert!(read_text_result.is_err());
    assert!(write_text_result.is_err());
    assert_eq!(sentinel_after, "do-not-touch");
}

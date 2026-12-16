use std::{fs, path::Path};

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};

use super::{
    super::{
        projects::stage_attachment_for_project,
        workspace::{chaojizhiti_dir, ensure_project_layout, ensure_project_workspace},
    },
    TestProject,
};

const TEN_MIB: usize = 10 * 1024 * 1024;

#[test]
fn attachments_are_staged_only_in_the_internal_app_data_workspace() {
    let app_data = TestProject::new();
    let code_project = TestProject::new();
    let canonical_code_project = fs::canonicalize(&code_project.0).unwrap();
    let workspace = ensure_project_workspace(&app_data.0, &canonical_code_project).unwrap();

    let staged = stage_attachment_for_project(
        &workspace.path,
        "attachment.txt",
        &BASE64.encode(b"internal-state"),
    )
    .unwrap();

    let staged_path = Path::new(&staged.relative_path);
    assert!(staged_path.is_absolute());
    assert!(staged_path.is_file());
    assert!(fs::canonicalize(staged_path)
        .unwrap()
        .starts_with(&workspace.path));
    assert!(!chaojizhiti_dir(&canonical_code_project).exists());
    assert!(!canonical_code_project.join(".thclaws").exists());
}

#[test]
fn attachment_rejects_invalid_base64_without_writing_a_file() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();

    let error =
        stage_attachment_for_project(&project.0, "invalid.bin", "not base64 ***").unwrap_err();

    assert!(error.contains("不是有效 Base64"));
    assert_eq!(
        fs::read_dir(chaojizhiti_dir(&project.0).join("state/uploads"))
            .unwrap()
            .count(),
        0
    );
}

#[test]
fn attachment_accepts_exactly_ten_mib_and_sanitizes_the_requested_filename() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let encoded = BASE64.encode(vec![0x5a; TEN_MIB]);

    let staged = stage_attachment_for_project(&project.0, "../unsafe<name>.bin", &encoded).unwrap();

    assert_eq!(staged.name, "unsafe_name_.bin");
    assert_eq!(staged.bytes, TEN_MIB);
    let target = Path::new(&staged.relative_path);
    assert!(target.is_absolute());
    assert!(target.starts_with(chaojizhiti_dir(&project.0).join("state/uploads")));
    assert!(staged.relative_path.ends_with("unsafe_name_.bin"));
    assert_eq!(fs::metadata(target).unwrap().len(), TEN_MIB as u64);
}

#[test]
fn attachment_rejects_content_larger_than_ten_mib() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let encoded = BASE64.encode(vec![0x5a; TEN_MIB + 1]);

    let error = stage_attachment_for_project(&project.0, "too-large.bin", &encoded).unwrap_err();

    assert!(error.contains("不能超过 10 MB"));
    assert_eq!(
        fs::read_dir(chaojizhiti_dir(&project.0).join("state/uploads"))
            .unwrap()
            .count(),
        0
    );
}

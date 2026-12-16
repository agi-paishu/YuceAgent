use std::fs;

#[cfg(any(unix, windows))]
use std::path::{Path, PathBuf};
#[cfg(windows)]
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

use super::{
    super::{
        kms::{
            ensure_kms_layout, import_kms_file, kms_active_names, kms_page_path, rebuild_kms_index,
            set_kms_active,
        },
        workspace::ensure_project_layout,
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
fn kms_pages_use_chaojizhiti_v2_layout_and_index() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let root = ensure_kms_layout(&project.0, "docs").unwrap();
    let page = kms_page_path(&project.0, "docs", "guide/start.md").unwrap();
    fs::create_dir_all(page.parent().unwrap()).unwrap();
    fs::write(&page, "# Start\n").unwrap();
    rebuild_kms_index(&project.0, &root, "docs").unwrap();
    assert!(page.ends_with(".chaojizhiti/state/kms/docs/pages/guide/start.md"));
    let index = fs::read_to_string(root.join("index.md")).unwrap();
    assert!(index.contains("(pages/guide/start.md)"));
}

#[test]
fn kms_page_paths_add_markdown_extension_and_reject_other_extensions() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let implicit = kms_page_path(&project.0, "docs", "guide/start").unwrap();
    assert!(implicit.ends_with(".chaojizhiti/state/kms/docs/pages/guide/start.md"));
    assert!(kms_page_path(&project.0, "docs", "guide/start.txt").is_err());
}

#[test]
fn rebuilding_kms_index_removes_deleted_pages_and_preserves_remaining_pages() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let root = ensure_kms_layout(&project.0, "docs").unwrap();
    let removed = kms_page_path(&project.0, "docs", "removed.md").unwrap();
    let kept = kms_page_path(&project.0, "docs", "kept.md").unwrap();
    fs::write(&removed, "# Removed\n").unwrap();
    fs::write(&kept, "# Kept\n").unwrap();
    rebuild_kms_index(&project.0, &root, "docs").unwrap();
    fs::remove_file(&removed).unwrap();
    rebuild_kms_index(&project.0, &root, "docs").unwrap();

    let index = fs::read_to_string(root.join("index.md")).unwrap();
    assert!(!index.contains("pages/removed.md"));
    assert!(index.contains("pages/kept.md"));
}

#[test]
fn kms_active_state_is_idempotent_and_can_be_removed_with_the_last_page() {
    let project = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let root = ensure_kms_layout(&project.0, "docs").unwrap();
    let page = kms_page_path(&project.0, "docs", "only.md").unwrap();
    fs::write(&page, "# Only page\n").unwrap();
    rebuild_kms_index(&project.0, &root, "docs").unwrap();

    set_kms_active(&project.0, "docs", true).unwrap();
    set_kms_active(&project.0, "docs", true).unwrap();
    assert_eq!(
        kms_active_names(&project.0)
            .unwrap()
            .into_iter()
            .collect::<Vec<_>>(),
        vec!["docs"]
    );

    fs::remove_file(&page).unwrap();
    rebuild_kms_index(&project.0, &root, "docs").unwrap();
    set_kms_active(&project.0, "docs", false).unwrap();

    assert!(!fs::read_to_string(root.join("index.md"))
        .unwrap()
        .contains("only.md"));
    assert!(!kms_active_names(&project.0).unwrap().contains("docs"));
}

#[cfg(any(unix, windows))]
#[test]
fn kms_layout_rejects_linked_knowledge_base_directory_without_external_writes() {
    let project = TestProject::new();
    let outside = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let sentinel = outside.0.join("sentinel.txt");
    fs::write(&sentinel, "untouched").unwrap();
    let linked_root = project
        .0
        .join(".chaojizhiti/state/kms/linked-knowledge-base");
    let _link = create_test_directory_link(&linked_root, &outside.0);

    let result = ensure_kms_layout(&project.0, "linked-knowledge-base");

    assert!(result.is_err());
    assert_eq!(fs::read_to_string(sentinel).unwrap(), "untouched");
    assert!(!outside.0.join("pages").exists());
    assert!(!outside.0.join("sources").exists());
    assert!(!outside.0.join("index.md").exists());
    assert!(!outside.0.join("log.md").exists());
}

#[cfg(any(unix, windows))]
#[test]
fn kms_pages_reject_linked_nested_directory_without_external_writes() {
    let project = TestProject::new();
    let outside = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let root = ensure_kms_layout(&project.0, "docs").unwrap();
    let sentinel = outside.0.join("sentinel.txt");
    fs::write(&sentinel, "untouched").unwrap();
    let linked_pages = root.join("pages/linked-section");
    let _link = create_test_directory_link(&linked_pages, &outside.0);

    let page_result = kms_page_path(&project.0, "docs", "linked-section/page.md");
    let rebuild_result = rebuild_kms_index(&project.0, &root, "docs");

    assert!(page_result.is_err());
    assert!(rebuild_result.is_err());
    assert_eq!(fs::read_to_string(sentinel).unwrap(), "untouched");
    assert!(!outside.0.join("page.md").exists());
}

#[cfg(any(unix, windows))]
#[test]
fn kms_directory_import_rejects_linked_source_entries() {
    let project = TestProject::new();
    let source = TestProject::new();
    let outside = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let target = ensure_kms_layout(&project.0, "docs").unwrap().join("pages");
    let sentinel = outside.0.join("secret.txt");
    fs::write(&sentinel, "outside secret").unwrap();
    let linked_source = source.0.join("linked.md");

    #[cfg(windows)]
    let _link = create_test_directory_link(&linked_source, &outside.0);
    #[cfg(unix)]
    let _link = {
        std::os::unix::fs::symlink(&sentinel, &linked_source).expect("create source file symlink");
        TestLinkGuard(linked_source.clone())
    };

    let result = import_kms_file(&project.0, &source.0, &linked_source, &target);

    assert!(result.is_err());
    assert!(!target.join("linked.md").exists());
    assert_eq!(fs::read_to_string(sentinel).unwrap(), "outside secret");
}

#[test]
fn kms_import_streams_regular_sources_and_can_replace_an_existing_page() {
    let project = TestProject::new();
    let source = TestProject::new();
    ensure_project_layout(&project.0).unwrap();
    let target = ensure_kms_layout(&project.0, "docs").unwrap().join("pages");
    let source_file = source.0.join("guide.txt");
    fs::write(&source_file, "first version").unwrap();

    import_kms_file(&project.0, &source.0, &source_file, &target).unwrap();
    assert_eq!(
        fs::read_to_string(target.join("guide.md")).unwrap(),
        "first version"
    );

    fs::write(&source_file, "second version").unwrap();
    import_kms_file(&project.0, &source.0, &source_file, &target).unwrap();
    assert_eq!(
        fs::read_to_string(target.join("guide.md")).unwrap(),
        "second version"
    );
}

mod kms;
mod mcp_skills;
mod process;
mod projects;
mod prompts;
mod runtime_contract;
mod support;
mod types;
mod workspace;

use std::{fs, path::PathBuf};
use uuid::Uuid;

pub(super) struct TestProject(pub(super) PathBuf);

impl TestProject {
    pub(super) fn new() -> Self {
        let path = std::env::temp_dir().join(format!("guang-agent-test-{}", Uuid::new_v4()));
        fs::create_dir_all(&path).expect("create test project");
        Self(path)
    }
}

impl Drop for TestProject {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

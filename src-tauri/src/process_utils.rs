use std::path::{Path, PathBuf};
use tokio::process::Command;

fn bundled_media_binary(directory: &Path, program: &str) -> Option<PathBuf> {
    if !matches!(program, "ffmpeg" | "ffprobe") {
        return None;
    }
    #[cfg(windows)]
    let file_name = format!("{program}.exe");
    #[cfg(not(windows))]
    let file_name = program.to_string();
    let candidate = directory.join(file_name);
    candidate.is_file().then_some(candidate)
}

fn resolve_program(program: &str) -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|executable| executable.parent().map(Path::to_path_buf))
        .and_then(|directory| bundled_media_binary(&directory, program))
        .unwrap_or_else(|| PathBuf::from(program))
}

pub fn hidden_command(program: &str) -> Command {
    let mut command = Command::new(resolve_program(program));
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    command
}

#[cfg(test)]
mod tests {
    use super::bundled_media_binary;
    use std::fs;

    #[test]
    fn bundled_media_binary_only_resolves_known_existing_tools() {
        let directory =
            std::env::temp_dir().join(format!("guang-ffmpeg-resolution-{}", std::process::id()));
        fs::create_dir_all(&directory).expect("create test directory");
        #[cfg(windows)]
        let ffprobe = directory.join("ffprobe.exe");
        #[cfg(not(windows))]
        let ffprobe = directory.join("ffprobe");
        fs::write(&ffprobe, b"test").expect("create test sidecar");

        assert_eq!(
            bundled_media_binary(&directory, "ffprobe"),
            Some(ffprobe.clone())
        );
        assert!(bundled_media_binary(&directory, "ffmpeg").is_none());
        assert!(bundled_media_binary(&directory, "other").is_none());

        fs::remove_file(ffprobe).expect("remove test sidecar");
        fs::remove_dir(directory).expect("remove test directory");
    }
}

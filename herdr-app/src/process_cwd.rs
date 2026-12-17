use std::path::PathBuf;

#[cfg(target_os = "linux")]
pub fn read(pid: u64) -> Option<PathBuf> {
    std::fs::read_link(format!("/proc/{pid}/cwd")).ok()
}

#[cfg(windows)]
pub fn read(_pid: u64) -> Option<PathBuf> {
    None
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::read;
    use std::io::{BufRead, BufReader, Write};
    use std::process::{Command, Stdio};

    #[test]
    fn follows_a_running_process_between_folders() {
        let mut child = Command::new("/bin/sh")
            .args(["-c", "while IFS= read -r dir; do cd \"$dir\" || exit; printf 'ready\\n'; done"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut input = child.stdin.take().unwrap();
        let mut output = BufReader::new(child.stdout.take().unwrap());
        let mut observed = Vec::new();
        let expected = [std::path::PathBuf::from("/"), std::env::temp_dir().canonicalize().unwrap()];
        for folder in &expected {
            writeln!(input, "{}", folder.display()).unwrap();
            let mut ready = String::new();
            output.read_line(&mut ready).unwrap();
            observed.push(read(child.id().into()));
        }
        drop(input);
        child.wait().unwrap();
        assert_eq!(observed, expected.into_iter().map(Some).collect::<Vec<_>>());
    }

    #[test]
    fn missing_process_has_no_folder() {
        assert_eq!(read(i32::MAX as u64), None);
        assert_eq!(read(u64::MAX), None);
    }
}

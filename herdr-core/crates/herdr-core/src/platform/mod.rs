//! What differs between Linux and Windows, behind one small
//! surface: connections, terminals, process trees, the console, files.
//! Everything above it is shared.

mod session;
pub use session::{LoginSession, holder_current};

#[cfg(unix)]
mod unix;
#[cfg(unix)]
pub use unix::*;

#[cfg(unix)]
mod unix_resume;
#[cfg(unix)]
pub(crate) use unix_resume::*;
#[cfg(windows)]
mod windows_resume;
#[cfg(windows)]
pub(crate) use windows_resume::*;

pub(crate) struct ResumeProcess {
    pub identity: crate::resume::Identity,
    pub parent: u32,
    pub user: String,
}

pub(crate) enum ProcessState {
    Alive(ResumeProcess),
    Gone,
    Unknown,
}

pub(crate) fn resume_env(key: &std::ffi::OsStr) -> bool {
    environment_key_eq(key, crate::resume::TOKEN)
}

pub(crate) fn resume_executable() -> std::io::Result<std::path::PathBuf> {
    let exe = std::env::current_exe()?;
    if exe.is_file() {
        return Ok(exe);
    }
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::ffi::OsStrExt;
        if let Some(path) = exe.as_os_str().as_bytes().strip_suffix(b" (deleted)") {
            let path = std::path::Path::new(std::ffi::OsStr::from_bytes(path));
            if path.is_file() {
                return Ok(path.to_path_buf());
            }
        }
    }
    Err(std::io::ErrorKind::NotFound.into())
}

#[cfg(target_os = "linux")]
pub mod systemd;
#[cfg(unix)]
mod unix_login;

const SESSION_PATHS: &[&str] = &[
    "HOME",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "XDG_STATE_HOME",
    "XDG_CONFIG_HOME",
    "XDG_DATA_HOME",
    "XDG_RUNTIME_DIR",
    "HC_SESSION",
    "HC_SOCKET",
];

pub(crate) const LOGIN_CAPTURE: &str = "HC_LOGIN_CAPTURE";

const CORE_INPUTS: &[&str] = &[
    "HC_SESSION",
    "HC_SOCKET",
    "HC_INSTALL_DIR",
    "HERDR_RELEASES_URL",
    "XDG_CONFIG_HOME",
    "XDG_DATA_HOME",
    "XDG_STATE_HOME",
    "XDG_RUNTIME_DIR",
    "HC_DRAFT_MS",
    "HC_FOREGROUND_MS",
    "HC_HEARTBEAT_MS",
    "HC_HOLDER_GRACE_MS",
    "HC_IMAGE_ANSWER_MS",
    "HC_QUIET_MS",
    "HC_READY_MS",
    "HC_RECONNECT_MS",
    "HC_RETAIN_MS",
    "HC_SETTLE_MS",
    "HC_SPAWN_MS",
    "HC_SSH",
    "HC_STARTED_MS",
    "HC_STITCH_MS",
];

pub(crate) fn capturing_login() -> bool {
    #[cfg(unix)]
    return std::env::var_os(LOGIN_CAPTURE).is_some();
    #[cfg(windows)]
    false
}

pub(crate) fn dump_login_environment() -> Option<i32> {
    #[cfg(unix)]
    return unix_login::maybe_dump();
    #[cfg(windows)]
    None
}

/// Build the new core's environment. Return whether it replaces the launcher's environment.
pub(crate) fn core_environment(cmd: &mut std::process::Command, state: &std::path::Path, implicit: bool) -> bool {
    #[cfg(unix)]
    if let Some(env) = unix_login::environment(cmd.get_program(), state, implicit) {
        if !implicit {
            for (key, _) in std::env::vars_os() {
                if !env.contains_key(&key) {
                    cmd.env_remove(key);
                }
            }
        }
        cmd.envs(env);
    }
    #[cfg(windows)]
    if implicit {
        let mut env = std::collections::BTreeMap::new();
        if let Err(error) = windows_env::refresh(&mut env) {
            use std::io::Write;
            if let Ok(mut log) = std::fs::OpenOptions::new().create(true).append(true).open(state.join("core.log")) {
                let _ = writeln!(log, "core: cannot read Windows user environment: {error}");
            }
            for name in [
                "SystemRoot",
                "windir",
                "ComSpec",
                "PATHEXT",
                "SystemDrive",
                "TEMP",
                "TMP",
                "PATH",
                "ProgramFiles",
                "ProgramFiles(x86)",
                "ProgramW6432",
                "ProgramData",
                "CommonProgramFiles",
                "CommonProgramFiles(x86)",
                "CommonProgramW6432",
                "OS",
                "PROCESSOR_ARCHITECTURE",
                "NUMBER_OF_PROCESSORS",
            ] {
                if !env.keys().any(|key| key.eq_ignore_ascii_case(name))
                    && let Ok(value) = std::env::var(name)
                {
                    env.insert(name.into(), value);
                }
            }
        }
        cmd.env_clear().envs(env);
        for &name in CORE_INPUTS.iter().chain(&["USERPROFILE", "LOCALAPPDATA", "APPDATA", "USERNAME"]) {
            if let Some(value) = std::env::var_os(name) {
                cmd.env(name, value);
            }
        }
    }
    implicit
}

/// Whether this core's systemd user manager stays alive after the last logout,
/// and the account an administrator can enable lingering for.
pub fn logout_linger() -> (Option<bool>, Option<String>) {
    #[cfg(target_os = "linux")]
    {
        systemd::logout_linger()
    }
    #[cfg(not(target_os = "linux"))]
    {
        (None, None)
    }
}

/// Refresh logout survival away from request handling.
pub fn start_logout_linger() {
    #[cfg(target_os = "linux")]
    systemd::start_logout_linger();
}

/// Whether foreground observations can distinguish a shell from its jobs.
pub fn foreground_tracks_jobs() -> bool {
    cfg!(unix)
}

pub fn login_session() -> Option<LoginSession> {
    None
}

pub fn connect_for_app(paths: &crate::paths::Paths) -> Result<Stream, crate::rpc::RpcError> {
    crate::client::connect_or_start(paths)
}

pub fn holder_can_start_core(_session: Option<LoginSession>) -> bool {
    true
}

/// Raise systemd's default soft limit for long-lived servers.
pub(crate) fn raise_nofile_limit() {
    #[cfg(unix)]
    if let Err(error) = unix::raise_nofile_limit() {
        eprintln!("cannot raise open file limit; using inherited limit: {error}");
    }
}

#[cfg(windows)]
mod windows;
#[cfg(windows)]
pub use windows::*;
#[cfg(windows)]
mod windows_exec;
#[cfg(windows)]
pub use windows_exec::*;
#[cfg(windows)]
mod windows_env;
#[cfg(windows)]
mod windows_foreground;
#[cfg(windows)]
mod windows_session;

/// Whether the host is shutting down (Windows also includes logout).
pub fn host_shutdown_in_progress() -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_SHUTTINGDOWN};
        // Keep USER32 statically linked: first loading it during shutdown can interrupt exit recording.
        unsafe { GetSystemMetrics(SM_SHUTTINGDOWN) != 0 }
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// What marks a process as an ssh login's.
pub const SSH_LOGIN: &[&str] = &["SSH_CONNECTION", "SSH_CLIENT", "SSH_TTY"];

/// This process's environment, without what isn't UTF-8.
pub fn utf8_vars() -> impl Iterator<Item = (String, String)> {
    std::env::vars_os().filter_map(|(k, v)| Some((k.into_string().ok()?, v.into_string().ok()?)))
}

pub(crate) fn environment_key_eq(key: &std::ffi::OsStr, name: &str) -> bool {
    if cfg!(windows) { key.eq_ignore_ascii_case(std::ffi::OsStr::new(name)) } else { key == name }
}

/// Application settings survive a restart; session paths and lifecycle marks do not move.
pub(crate) fn restored_environment(
    saved: impl IntoIterator<Item = (std::ffi::OsString, std::ffi::OsString)>,
    current: impl IntoIterator<Item = (std::ffi::OsString, std::ffi::OsString)>,
    fresh: bool,
) -> std::collections::BTreeMap<std::ffi::OsString, std::ffi::OsString> {
    use std::ffi::OsStr;
    let current: std::collections::BTreeMap<_, _> = current.into_iter().collect();
    #[allow(unused_mut)]
    let mut saved: Vec<_> = saved.into_iter().collect();
    #[cfg(target_os = "linux")]
    let service = fresh
        && current.contains_key(OsStr::new("INVOCATION_ID"))
        && current.get(OsStr::new("XDG_RUNTIME_DIR")).is_some_and(|dir| dir == systemd::runtime_dir().as_os_str());
    #[cfg(target_os = "linux")]
    let ssh = service && saved.iter().any(|(k, _)| SSH_LOGIN.iter().any(|name| k == name));
    #[cfg(target_os = "linux")]
    if service {
        let utf8 =
            saved.into_iter().filter_map(|(k, v)| Some((k.into_string().ok()?, v.into_string().ok()?))).collect();
        saved = systemd::service_env(utf8).into_iter().map(|(k, v)| (k.into(), v.into())).collect();
    }
    #[cfg(not(target_os = "linux"))]
    let _ = fresh;
    let named = environment_key_eq;
    let local = |key: &OsStr| {
        #[allow(unused_mut)]
        let mut keep = SESSION_PATHS.iter().any(|name| named(key, name));
        #[cfg(target_os = "linux")]
        {
            keep |= systemd::SERVICE.iter().any(|name| named(key, name));
            keep |= ssh && systemd::SESSION.iter().any(|name| named(key, name));
        }
        keep
    };
    let discarded = |key: &OsStr| {
        [
            crate::sweep::VAR,
            crate::sweep::RUNTIME,
            LOGIN_CAPTURE,
            crate::resume::TOKEN,
        ]
        .iter()
        .any(|name| named(key, name))
    };
    let mut env: std::collections::BTreeMap<_, _> =
        saved.into_iter().filter(|(key, _)| !local(key) && !discarded(key)).collect();
    env.extend(current.into_iter().filter(|(key, _)| local(key) && !discarded(key)));
    env.insert(crate::sweep::RUNTIME.into(), "1".into());
    env
}

/// The core's environment as programs get it: never an ssh login's marks,
/// and on Linux the login session as the user manager has it now.
pub async fn program_env() -> std::collections::BTreeMap<String, String> {
    #[allow(unused_mut)]
    let mut env: std::collections::BTreeMap<String, String> = utf8_vars().collect();
    #[cfg(target_os = "linux")]
    {
        env.retain(|k, _| !systemd::SERVICE.contains(&k.as_str()));
        if let Ok(Some(manager)) = tokio::task::spawn_blocking(systemd::manager_env).await {
            systemd::apply_session(&mut env, &manager);
        }
    }
    #[cfg(windows)]
    {
        env = tokio::task::spawn_blocking(move || {
            if let Err(error) = windows_env::refresh(&mut env) {
                eprintln!("cannot refresh Windows environment; using inherited settings: {error}");
            }
            env
        })
        .await
        .expect("environment reader panicked");
    }
    env.retain(|k, _| !SSH_LOGIN.contains(&k.as_str()));
    drop_unreachable_displays(&mut env);
    env
}

/// 32 random hex digits (ids, socket and folder names).
pub fn random_hex() -> String {
    let mut bytes = [0u8; 16];
    random_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Signal numbers as the holder protocol carries them (the Unix ones; the
/// Windows holder maps them onto its own means).
pub mod signal {
    pub const HUP: i32 = 1;
    pub const INT: i32 = 2;
    pub const KILL: i32 = 9;
    pub const TERM: i32 = 15;
}

#[cfg(test)]
#[path = "environment_tests.rs"]
mod environment_tests;

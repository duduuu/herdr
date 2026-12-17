"""Build the two local Windows x64 debug binaries, then verify a disposable session."""

import argparse
import hashlib
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import urllib.request
import zipfile


APP = Path(__file__).resolve().parents[1]
CORE = APP.parent / "herdr-core"
TOOLS = APP / "target" / "tools"
RUST = "1.95.0"
HOST = "x86_64-pc-windows-msvc"
ZIG = "zig-x86_64-windows-0.16.0"
CLANG = "libclang-18.1.1-py2.py3-none-win_amd64.whl"


def download(url, digest):
    path = TOOLS / url.rsplit("/", 1)[1]
    if not path.is_file():
        print("Fetching", path.name, flush=True)
        part = path.with_suffix(".part")
        with urllib.request.urlopen(url, timeout=90) as src, part.open("wb") as dest:
            shutil.copyfileobj(src, dest)
        if hashlib.sha256(part.read_bytes()).hexdigest() != digest:
            raise RuntimeError(f"Checksum mismatch for {path.name}")
        part.replace(path)
    elif hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise RuntimeError(f"Checksum mismatch for {path}")
    return path


def prepare(env):
    TOOLS.mkdir(parents=True, exist_ok=True)
    env.update(CARGO_HOME=str(TOOLS / "cargo"), RUSTUP_HOME=str(TOOLS / "rustup"),
               RUSTUP_TOOLCHAIN=RUST + "-" + HOST, CARGO_NET_GIT_FETCH_WITH_CLI="true",
               ZIG_GLOBAL_CACHE_DIR=str(TOOLS / "zig-cache"), CARGO_PROFILE_DEV_DEBUG="0")
    env.pop("CARGO_TARGET_DIR", None)
    env.pop("CARGO_BUILD_TARGET", None)
    env.pop("RUSTC", None)
    env.pop("RUSTC_WRAPPER", None)
    rust = TOOLS / "rustup/toolchains" / (RUST + "-" + HOST) / "bin"
    if not (rust / "cargo.exe").is_file():
        url = f"https://static.rust-lang.org/rustup/dist/{HOST}/rustup-init.exe"
        with urllib.request.urlopen(url + ".sha256", timeout=30) as response:
            digest = response.read().decode("ascii").split()[0]
        installer = download(url, digest)
        subprocess.run([installer, "-y", "--no-modify-path", "--profile", "minimal",
                        "--default-host", HOST, "--default-toolchain", RUST], env=env, check=True)
    if not (TOOLS / ZIG / "zig.exe").is_file():
        archive = download(f"https://ziglang.org/download/0.16.0/{ZIG}.zip",
                           "68659eb5f1e4eb1437a722f1dd889c5a322c9954607f5edcf337bc3684a75a7e")
        with zipfile.ZipFile(archive) as z:
            z.extractall(TOOLS)
    clang = TOOLS / "libclang"
    if not (clang / "libclang.dll").is_file():
        archive = download("https://files.pythonhosted.org/packages/0b/2d/"
                           "3f480b1e1d31eb3d6de5e3ef641954e5c67430d5ac93b7fa7e07589576c7/" + CLANG,
                           "4dd2d3b82fab35e2bf9ca717d7b63ac990a3519c7e312f19fa8e86dcc712f7fb")
        clang.mkdir(exist_ok=True)
        with zipfile.ZipFile(archive) as z:
            dll, = [name for name in z.namelist() if name.endswith("/libclang.dll")]
            (clang / "libclang.dll").write_bytes(z.read(dll))
    env.update(ZIG=str(TOOLS / ZIG / "zig.exe"), LIBCLANG_PATH=str(clang),
               PATH=os.pathsep.join([str(rust), str(TOOLS / ZIG), env["PATH"]]))
    for cmd in ([rust / "rustc.exe", "--version"], [env["ZIG"], "version"]):
        subprocess.run(cmd, check=True, env=env)
    return rust / "cargo.exe"


def build():
    if sys.platform != "win32" or platform.machine().upper() not in ("AMD64", "X86_64"):
        raise SystemExit("This build script requires Windows x64 and MSVC Build Tools.")
    if not (CORE / "Cargo.toml").is_file():
        raise SystemExit("Check out herdr-core beside herdr-app.")
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith(("HC_", "HERDR_"))}
    for repo in (CORE, APP):
        print("Checking", repo.name, "Ghostty revision", flush=True)
        subprocess.run(["git", "submodule", "update", "--init", "--depth", "1", "--", "vendor/ghostty"],
                       cwd=repo, env=env, check=True)
    cargo = prepare(env)
    for repo in (CORE, APP):
        print("Building", repo.name, flush=True)
        cmd = [cargo, "build", "--locked", "-p", repo.name, "--bin", repo.name]
        if repo == APP:
            cmd.extend(["--config", 'profile.dev.package."*".opt-level=0',
                        "--config", "profile.dev.package.herdr-shell.opt-level=0"])
        subprocess.run(cmd, cwd=repo, env=env, check=True)
        if repo == CORE:
            subprocess.run([shutil.which("pwsh.exe") or "powershell.exe", "-NoProfile", "-File", "scripts/fetch-conpty.ps1",
                            "-Dest", str(CORE / "target/debug")], cwd=repo, env=env, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build-only", action="store_true")
    args = parser.parse_args()
    log = APP / "target/build-windows.log"
    log.parent.mkdir(exist_ok=True)
    if os.environ.get("HERDR_BUILD_CHILD") != "1":
        with log.open("wb") as report:
            child = subprocess.Popen([sys.executable, "-u", *sys.argv], stdout=subprocess.PIPE,
                                     stderr=subprocess.STDOUT, env=dict(os.environ, HERDR_BUILD_CHILD="1"))
            for line in child.stdout:
                report.write(line)
                report.flush()
                sys.stdout.buffer.write(line)
                sys.stdout.buffer.flush()
            raise SystemExit(child.wait())
    build()
    if not args.build_only:
        subprocess.run([sys.executable, APP / "scripts/run-isolated.py", "--smoke"], check=True)

"""Run the local debug builds with disposable app settings and a private core."""

import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import tempfile
import time


def smoke_test(app, hc, root, env):
    """Drive just this instance through its private control socket."""
    def call(binary, *args):
        return subprocess.run([binary, *args], cwd=root, env=env, capture_output=True, timeout=15)

    def checked(result):
        if result.returncode:
            raise RuntimeError((result.stderr or result.stdout).decode("utf-8", "replace"))
        return json.loads(result.stdout)

    app_version = call(app, "--version")
    core_version = call(hc, "--version")
    for result, prefix in [(app_version, b"herdr-app "), (core_version, b"hc ")]:
        if result.returncode or not result.stdout.startswith(prefix):
            raise RuntimeError(f"Unexpected build version: {result}")
        print(result.stdout.decode().strip(), flush=True)
    marker = "herdr-smoke-" + secrets.token_hex(5)
    options = json.dumps({
        "name": "Smoke test", "folder": str(root),
        "argv": [sys.executable, "-I", "-u", "-c",
                 f"import time; print('{marker}'); time.sleep(90)"],
    })
    process = subprocess.Popen([app], cwd=root, env=env, stdin=subprocess.DEVNULL)
    try:
        deadline = time.monotonic() + 90
        while True:
            if process.poll() is not None:
                raise RuntimeError(f"Herdr exited during startup ({process.returncode})")
            status = call(app, "status")
            if status.returncode == 0:
                created = call(app, "do", "space.new", options)
                if created.returncode == 0 or b"unavailable" not in created.stdout:
                    terminal = checked(created)["terminal"]
                    break
            if time.monotonic() >= deadline:
                raise TimeoutError(f"The private window did not become ready: {status}")
            time.sleep(0.5)
        server = checked(call(hc, "server", "status", "--json"))
        if server["version"] != core_version.stdout.decode().strip().split()[1]:
            raise RuntimeError(f"Unexpected running core version {server['version']}")
        deadline = time.monotonic() + 20
        while True:
            output = checked(call(hc, "read", terminal, "--json"))
            if marker in output["text"]:
                break
            if time.monotonic() >= deadline:
                raise RuntimeError("Test terminal did not produce the expected output")
            time.sleep(0.25)
        status = checked(call(app, "status"))
        if status["errors"] or not status["layout"]:
            raise RuntimeError(f"Invalid window state: {status}")
        print(f"Window {process.pid}, layout {status['layout']}, core {server['pid']}, "
              f"terminal {terminal} output verified.", flush=True)
        call(app, "do", "app.quit")
        if process.wait(timeout=15) != 0:
            raise RuntimeError(f"Herdr exited with {process.returncode}")
        return 0
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=10)


def run(workspace, smoke=False):
    suffix = ".exe" if os.name == "nt" else ""
    app = workspace / "herdr-app/target/debug" / ("herdr-app" + suffix)
    core = workspace / "herdr-core/target/debug" / ("herdr-core" + suffix)
    for binary in (app, core):
        if not binary.is_file():
            raise SystemExit(f"Build both local projects first. Missing {binary}")

    with tempfile.TemporaryDirectory(prefix="hdr-") as folder:
        root = Path(folder).resolve()
        session = "test-" + secrets.token_hex(8)
        env = {k: v for k, v in os.environ.items() if not k.upper().startswith(("HC_", "HERDR_"))}
        for kind in ("CACHE", "CONFIG", "DATA", "STATE"):
            env[f"XDG_{kind}_HOME"] = str(root / kind.lower())
        tools = root / "bin"
        tools.mkdir()
        hc = tools / ("hc" + suffix)
        shutil.copy2(core, hc)
        if os.name == "nt":
            for relative in ("conpty/conpty.dll", "conpty/x64/OpenConsole.exe"):
                file = core.parent / relative
                if file.is_file():
                    (tools / relative).parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(file, tools / relative)
        env.update(
            HC_SESSION=session,
            HERDR_APP_ID="herdr-" + session,
            HERDR_APP_HOME=str(root / "app"),
            HERDR_APP_ISOLATED="1",
            HERDR_CORE_DIRS=str(tools),
            PATH=os.pathsep.join([str(tools), str(app.parent), env.get("PATH", "")]),
        )
        print(f"Herdr {session} - test terminals and settings are discarded on exit.", flush=True)

        def command(*args):
            return subprocess.run([hc, *args], cwd=root, env=env, capture_output=True, timeout=20)

        try:
            if smoke:
                return smoke_test(app, hc, root, env)
            return subprocess.run([app], cwd=root, env=env).returncode
        finally:
            # Holders survive server stop. Only address the private session via our own hc.
            try:
                result = command("ls", "--json")
                if result.returncode == 0:
                    for terminal in json.loads(result.stdout).get("terminals", []):
                        command("kill", terminal["address"]).check_returncode()
            finally:
                command("server", "stop").check_returncode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--smoke", action="store_true", help="Verify a live window and terminal, then exit")
    args = parser.parse_args()
    code = run(Path(__file__).resolve().parents[2], args.smoke)
    if args.smoke and code == 0:
        print("PASS: isolated window, terminal output, shutdown and temporary directory cleanup")
    raise SystemExit(code)

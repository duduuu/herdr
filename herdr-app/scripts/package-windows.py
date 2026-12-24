"""Build release binaries and pack an offline Windows installer bundle.

    python scripts/package-windows.py              -> dist/Herdr-internal-<version>-windows-x86_64.zip
    python scripts/package-windows.py --no-build   reuse the release binaries already built

The bundle holds herdr-app, herdr-core (with ConPTY), herdr-pets-win and
herdr-mods, plus install.cmd / install.ps1 that install them without network
access. <version> is this build's own, from the VERSION file at the top of the
repository; VERSION.txt in the bundle lists the app and core versions too.
"""

import argparse
import hashlib
import os
from pathlib import Path
import re
import runpy
import shutil
import subprocess
import sys
import tempfile
import zipfile


APP = Path(__file__).resolve().parents[1]
CORE = APP.parent / "herdr-core"
PETS = APP.parent / "herdr-pets-win"
MODS = APP.parent / "herdr-mods"
VERSION = APP.parent / "VERSION"
TEMPLATE = APP / "distribution/internal"


def version(cargo_toml):
    return re.search(r'^version = "(.+)"', cargo_toml.read_text(encoding="utf-8"), re.M).group(1)


def versions():
    return [f"Herdr internal {VERSION.read_text(encoding='utf-8').strip()}",
            f"herdr-app {version(APP / 'Cargo.toml')}",
            f"herdr-core {version(CORE / 'crates/herdr-core/Cargo.toml')}"]


def powershell():
    return shutil.which("pwsh.exe") or "powershell.exe"


def build(env):
    cargo = runpy.run_path(str(APP / "scripts/build-windows.py"))["prepare"](env)
    for repo in (CORE, APP):
        print("Building", repo.name, "(release)", flush=True)
        subprocess.run([cargo, "build", "--release", "--locked", "-p", repo.name, "--bin", repo.name],
                       cwd=repo, env=env, check=True)
    subprocess.run([powershell(), "-NoProfile", "-File", "scripts/fetch-conpty.ps1",
                    "-Dest", str(CORE / "target/release")], cwd=CORE, env=env, check=True)


def core_zip(dest):
    release = CORE / "target/release"
    files = {
        "herdr-core.exe": release / "herdr-core.exe",
        "conpty/conpty.dll": release / "conpty/conpty.dll",
        "conpty/x64/OpenConsole.exe": release / "conpty/x64/OpenConsole.exe",
        "LICENSE": CORE / "LICENSE",
        "THIRD-PARTY-NOTICES": CORE / "crates/herdr-core/THIRD-PARTY-NOTICES",
    }
    for notice in (CORE / "distribution/windows").iterdir():
        files["conpty/" + notice.name] = notice
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as z:
        for name, path in files.items():
            if not path.is_file():
                raise SystemExit(f"Missing {path}")
            z.write(path, name)


def stage(root):
    app = root / "app"
    app.mkdir(parents=True)
    shutil.copy2(APP / "target/release/herdr-app.exe", app)
    shutil.copy2(APP / "assets/icons/herdr-ui-icon-clean.svg", app / "herdr-app.svg")
    for notice in ("LICENSE", "THIRD-PARTY-NOTICES"):
        shutil.copy2(APP / notice, app)
    # Dot-sourced by install.ps1 for its tested folder swap.
    shutil.copy2(APP / "scripts/install-windows.ps1", app / "install-app-files.ps1")

    core = root / "core"
    core.mkdir()
    core_zip(core / "herdr-core.zip")
    shutil.copy2(CORE / "distribution/install.ps1", core / "install-core.ps1")

    pets = root / "pets"
    subprocess.run([powershell(), "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                    str(PETS / "build.ps1"), "-OutDir", str(pets)], check=True)
    shutil.copytree(PETS / "assets", pets / "assets")
    shutil.copytree(PETS / "herdr-app-mod", pets / "mod")
    shutil.copy2(PETS / "scripts/install-herdr-layout.js", pets)

    mods = root / "mods"
    # Without the typings `herdr-app check` leaves in the source folders.
    shutil.copytree(MODS / "mods", mods / "mods", ignore=shutil.ignore_patterns("*.d.ts", "jsconfig.json"))
    for name in ("install.ps1", "setup-layout.js", "README.md"):
        shutil.copy2(MODS / name, mods)

    (root / "VERSION.txt").write_text("\n".join(versions()) + "\n", encoding="utf-8")
    for name in ("install.cmd", "install.ps1", "README.txt"):
        shutil.copy2(TEMPLATE / name, root / name)


def main():
    if sys.platform != "win32":
        raise SystemExit("This script requires Windows.")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--no-build", action="store_true", help="reuse the existing release binaries")
    args = parser.parse_args()
    for repo in (CORE, PETS, MODS):
        if not repo.is_dir():
            raise SystemExit(f"Check out {repo.name} beside herdr-app.")

    env = {k: v for k, v in os.environ.items() if not k.upper().startswith(("HC_", "HERDR_"))}
    if not args.no_build:
        build(env)

    name = f"Herdr-internal-{VERSION.read_text(encoding='utf-8').strip()}-windows-x86_64"
    out = APP / "dist" / f"{name}.zip"
    out.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work) / name
        stage(root)
        part = out.with_suffix(".part")
        with zipfile.ZipFile(part, "w", zipfile.ZIP_DEFLATED) as z:
            for path in sorted(root.rglob("*")):
                if path.is_file():
                    z.write(path, path.relative_to(root.parent).as_posix())
        part.replace(out)
    digest = hashlib.sha256(out.read_bytes()).hexdigest()
    print(", ".join(versions()))
    print(f"{out} ({out.stat().st_size // (1024 * 1024)} MB, sha256 {digest})")


if __name__ == "__main__":
    main()

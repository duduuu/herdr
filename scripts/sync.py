"""Replace herdr-app, herdr-core and herdr-pets-win with the current state of
a herdrdev working folder, and commit that as one snapshot.

    python scripts/sync.py                  source: ../herdrdev
    python scripts/sync.py --source DIR
    python scripts/sync.py --no-commit      stage only

herdr-app and herdr-core are taken from their committed HEAD (uncommitted
changes are refused), byte for byte, with their Ghostty submodule pointers.
Their history stays in herdrdev, where upstream releases are merged; this
repository only holds snapshots. herdr-pets-win is copied as it is on disk,
without build output.
"""

import argparse
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]
REPOS = ("herdr-app", "herdr-core")
PETS = "herdr-pets-win"
PETS_SKIP = {"dist", "bin", "obj", ".vs", "__pycache__", "node_modules"}


def git(*args, cwd=ROOT, input=None):
    result = subprocess.run(["git", *args], cwd=cwd, input=input, capture_output=True, text=True)
    if result.returncode:
        raise SystemExit(f"git {' '.join(args)} failed in {cwd}:\n{result.stderr.strip()}")
    return result.stdout.strip()


def remove(path):
    def writable(func, target, _):
        Path(target).chmod(stat.S_IWRITE)
        func(target)

    if path.is_dir():
        shutil.rmtree(path, onerror=writable)
    elif path.exists():
        path.unlink()


def take_repo(source, name):
    src = source / name
    if git("status", "--porcelain", "--untracked-files=no", cwd=src):
        raise SystemExit(f"{src} has uncommitted changes: commit them first.")
    info = {
        "branch": git("rev-parse", "--abbrev-ref", "HEAD", cwd=src),
        "commit": git("rev-parse", "--short", "HEAD", cwd=src),
        "upstream": git("describe", "--tags", "--abbrev=0", "--match", "v*", cwd=src),
    }
    # Only the commit's tree is used; the fetched history stays unreachable here.
    git("fetch", "--quiet", "--no-tags", str(src), "HEAD")
    git("rm", "-r", "--quiet", "--cached", "--ignore-unmatch", "--", name)
    git("read-tree", f"--prefix={name}/", "FETCH_HEAD^{tree}")
    git("checkout-index", "--force", "-z", "--stdin", input=git("ls-files", "-z", "--", name))
    git("clean", "-fdq", "--", name)

    # git reads submodules only from the top-level .gitmodules.
    text = (src / ".gitmodules").read_text(encoding="utf-8") if (src / ".gitmodules").is_file() else ""
    text = re.sub(r'\[submodule "([^"]+)"\]', lambda m: f'[submodule "{name}/{m.group(1)}"]', text)
    text = re.sub(r"(?m)^(\s*path\s*=\s*)(\S.*)$", lambda m: f"{m.group(1)}{name}/{m.group(2)}", text)
    return info, text


def take_pets(source):
    src, dest = source / PETS, ROOT / PETS
    if not src.is_dir():
        raise SystemExit(f"Missing {src}")
    remove(dest)
    shutil.copytree(src, dest, ignore=lambda _dir, names: [n for n in names if n in PETS_SKIP])
    git("add", "--all", "--", PETS)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=ROOT.parent / "herdrdev")
    parser.add_argument("--no-commit", action="store_true")
    args = parser.parse_args()
    source = args.source.resolve()

    infos, modules = {}, []
    for name in REPOS:
        infos[name], text = take_repo(source, name)
        modules.append(text.strip())
    take_pets(source)
    (ROOT / ".gitmodules").write_text("\n".join(m for m in modules if m) + "\n", encoding="utf-8")
    git("add", "--", ".gitmodules")

    summary = ", ".join(f"{n} {i['upstream']} ({i['branch']} {i['commit']})" for n, i in infos.items())
    if subprocess.run(["git", "diff", "--cached", "--quiet"], cwd=ROOT).returncode == 0:
        print("Nothing changed since the last sync.")
        return
    print(git("diff", "--cached", "--stat").splitlines()[-1])
    if args.no_commit:
        print("Staged:", summary)
        return
    git("commit", "--quiet", "-m", f"sync: {summary}, {PETS}")
    print(git("log", "--oneline", "-1"))


if __name__ == "__main__":
    sys.exit(main())

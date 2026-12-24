"""Follow the official Herdr releases from this repository.

    python scripts/upstream.py check                    is there a newer release?
    python scripts/upstream.py merge herdr-app          merge the newest release
    python scripts/upstream.py merge herdr-core --to v0.1.24

scripts/upstream.json records the release each folder is based on. A merge
applies what upstream changed between that release and the new one to the
folder, keeping our changes, and commits it together with the new record. It is
an ordinary git cherry-pick, so conflicts show up in `git status`:

    resolve, `git add`, `git commit --no-edit`     finish
    git cherry-pick --abort                        give up, back to before

Upstream history is kept under refs/upstream/<folder>/, which is never pushed.
"""

import argparse
import json
from pathlib import Path
import re
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]
RECORD = "scripts/upstream.json"


def run(*args, input=None):
    # Bytes in and out: text mode would turn \n into \r\n on Windows.
    data = input.encode("utf-8") if isinstance(input, str) else input
    return subprocess.run(["git", *args], cwd=ROOT, input=data, capture_output=True)


def git(*args, input=None):
    result = run(*args, input=input)
    if result.returncode:
        raise SystemExit(f"git {' '.join(args)} failed:\n{result.stderr.decode('utf-8', 'replace').strip()}")
    return result.stdout.decode("utf-8")


def number(version):
    return tuple(int(part) for part in version[1:].split("."))


def releases(url):
    names = re.findall(r"refs/tags/(v\d+\.\d+\.\d+)$", git("ls-remote", "--tags", "--refs", url), re.M)
    return sorted(names, key=number)


def with_entries(tree, entries):
    """The tree with some of its direct entries replaced: {name: (mode, type, id)}."""
    lines = {}
    for line in git("ls-tree", "-z", tree).split("\0"):
        if line:
            lines[line.split("\t", 1)[1]] = line
    for name, (mode, kind, oid) in entries.items():
        lines[name] = f"{mode} {kind} {oid}\t{name}"
    return git("mktree", "-z", input="".join(f"{line}\0" for line in lines.values())).strip()


def blob(text):
    return ("100644", "blob", git("hash-object", "-w", "--stdin", input=text).strip())


def submodules(trees):
    """git reads submodules only from the top-level .gitmodules."""
    parts = []
    for name, tree in trees.items():
        found = run("cat-file", "blob", f"{tree}:.gitmodules")
        text = found.stdout.decode("utf-8") if found.returncode == 0 else ""
        text = re.sub(r'\[submodule "([^"]+)"\]', lambda m: f'[submodule "{name}/{m.group(1)}"]', text)
        text = re.sub(r"(?m)^(\s*path\s*=\s*)(\S.*)$", lambda m: f"{m.group(1)}{name}/{m.group(2)}", text)
        parts.append(text.strip())
    return "\n".join(part for part in parts if part) + "\n"


def snapshot(record, name, tree):
    """This repository's HEAD, but with the folder exactly as upstream released it."""
    trees = {n: git("rev-parse", f"HEAD:{n}").strip() for n in record}
    trees[name] = tree
    scripts = with_entries("HEAD:scripts", {"upstream.json": blob(json.dumps(record, indent=2) + "\n")})
    return with_entries("HEAD^{tree}", {
        name: ("040000", "tree", tree),
        "scripts": ("040000", "tree", scripts),
        ".gitmodules": blob(submodules(trees)),
    })


def check(record):
    newer = False
    for name, info in record.items():
        found = [v for v in releases(info["url"]) if number(v) > number(info["version"])]
        newer = newer or bool(found)
        print(f"{name}: {info['version']}", f"-> {found[-1]} available ({', '.join(found)})" if found else "(newest)")
    if newer:
        print("\nMerge one with: python scripts/upstream.py merge <folder>")


def merge(record, name, to):
    if git("status", "--porcelain", "--untracked-files=no", "--ignore-submodules=dirty").strip():
        raise SystemExit("There are uncommitted changes: commit them first.")
    info = record[name]
    old = info["version"]
    known = releases(info["url"])
    new = to or (known[-1] if known else old)
    if new not in known:
        raise SystemExit(f"{name} has no release {new}.")
    if number(new) <= number(old):
        print(f"{name} is already based on {old}.")
        return 0

    refs = {v: f"refs/upstream/{name}/{v}" for v in (old, new)}
    git("fetch", "--quiet", "--no-tags", info["url"], *(f"+refs/tags/{v}:{ref}" for v, ref in refs.items()))
    base, target = (git("rev-parse", f"{refs[v]}^{{commit}}").strip() for v in (old, new))
    if base != info["commit"]:
        raise SystemExit(f"Upstream moved {old}: expected {info['commit']}, got {base}.")

    before = snapshot(record, name, git("rev-parse", f"{base}^{{tree}}").strip())
    after_record = {**record, name: {**info, "version": new, "commit": target}}
    after = snapshot(after_record, name, git("rev-parse", f"{target}^{{tree}}").strip())
    parent = git("commit-tree", before, "-m", f"{name} {old}").strip()
    change = git("commit-tree", after, "-p", parent, "-m", f"merge: {name} {new} (from {old})").strip()

    result = run("cherry-pick", change)
    conflicts = [p for p in git("diff", "--name-only", "--diff-filter=U", "-z").split("\0") if p]
    if result.returncode and not conflicts:
        raise SystemExit(result.stderr.decode("utf-8", "replace").strip())
    if conflicts:
        print(f"{name} {old} -> {new}: {len(conflicts)} files need a decision:")
        print("\n".join(f"  {path}" for path in conflicts))
        print("\nResolve them and `git add` each, then: git commit --no-edit")
        print("Or go back to before the merge:        git cherry-pick --abort")
    else:
        print(f"{name} {old} -> {new}: merged and committed.")
    if git("diff", "--submodule=short", base, target, "--", "vendor/ghostty").strip():
        print("Ghostty changed as well. Afterwards: git submodule update --init --depth 1")
    return 1 if conflicts else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("check", help="look for newer releases")
    record = json.loads((ROOT / RECORD).read_text(encoding="utf-8"))
    command = commands.add_parser("merge", help="merge a release into its folder")
    command.add_argument("folder", choices=list(record))
    command.add_argument("--to", metavar="VERSION", help="a release tag (default: the newest)")
    args = parser.parse_args()
    if args.command == "check":
        return check(record)
    return merge(record, args.folder, args.to)


if __name__ == "__main__":
    sys.exit(main())

# Herdr (internal build)

Windows/Linux build of [Herdr](https://github.com/herdrdev/herdr-app) prepared for use on a company network,
plus a desktop pets companion for Windows.

| Folder | What | Based on |
|---|---|---|
| `herdr-app/` | Herdr desktop app (GPUI) | [herdrdev/herdr-app](https://github.com/herdrdev/herdr-app) |
| `herdr-core/` | `hc`, the terminal runtime the app talks to | [herdrdev/herdr-core](https://github.com/herdrdev/herdr-core) |
| `herdr-pets-win/` | Desktop pets that react to agent status, and their Herdr mod | original |
| `herdr-mods/` | Herdr mods: Markdown viewer, HTML viewer, scheduled automations, agent session history | original |

The upstream release each folder is based on is recorded in `scripts/upstream.json`.

## What this build changes

- Telemetry, feedback, update downloads and remote machine connections are disabled.
- macOS support is removed: Windows and Linux only.
- An offline installer bundle for Windows (app, core, pets and mods together).

Details: [`herdr-app/docs/internal/removed-features.md`](herdr-app/docs/internal/removed-features.md).

## Install (Windows x64)

Download `Herdr-internal-*-windows-x86_64.zip` from
[Releases](../../releases), extract it and run `install.cmd`.
No admin rights or network access are needed. See `README.txt` inside the zip.

Releases have their own version, in `VERSION`; each release lists the herdr-app and herdr-core versions it contains.

## Build

The build scripts expect the folders side by side, as here.

```powershell
git submodule update --init --depth 1                     # Ghostty sources
python herdr-app\scripts\build-windows.py --build-only    # debug build of core and app
python herdr-app\scripts\run-isolated.py                  # try it without touching an installed Herdr
python herdr-app\scripts\package-windows.py               # release build -> herdr-app\dist\*.zip
```

`build-windows.py` puts Rust, Zig and libclang into `herdr-app\target\tools`.
MSVC Build Tools must already be installed.

## Following upstream

All work happens in this repository. New official releases are merged into
their folder with:

```powershell
python scripts\upstream.py check              # is there a newer release?
python scripts\upstream.py merge herdr-app    # merge it, keeping our changes
```

Conflicts are expected where this build removed something upstream still
changes. Resolve them, `git add` them and run `git commit --no-edit`, or undo
the merge with `git cherry-pick --abort`.

## License

herdr-app and herdr-core are Apache 2.0; see `LICENSE` and `THIRD-PARTY-NOTICES`
in each folder. This is not an official Herdr release.

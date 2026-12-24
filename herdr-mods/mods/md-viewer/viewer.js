// What the Markdown and HTML viewers share. Each mod folder has to work on its
// own, so both carry this file; tests/ checks the two copies are the same.
import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { exec, focused, notify, panes, run, setShared, settings, shared, spaces, theme, window } from "herdr";

const MAX_FILES = 500;
const SKIP = ["node_modules", "target", "dist", "build", "vendor", "__pycache__"];

export const nativeWindows = () => window()?.platform === "windows" && !settings()?.wsl;
export const slashes = (path) => path.replace(/\\/g, "/");
export const baseName = (path) => slashes(path).split("/").pop();
export const parentOf = (path) => slashes(path).replace(/\/[^/]*$/, "") || "/";
// PowerShell reads curly single quotes as quotes too, so they're doubled like '.
export const psQuote = (text) => `'${text.replace(/['‘’‚‛]/g, "$&$&")}'`;

export function powershell(script, options) {
  return exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    `$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); ${script}`], options);
}

// `rel` as a link in a file in `folder`: absolute paths stay, "." and ".." resolve.
export function resolvePath(folder, rel) {
  let path = slashes(rel);
  if (!/^([a-z]:)?\//i.test(path)) path = `${slashes(folder)}/${path}`;
  const root = /^(\/\/|[a-z]:\/|\/)/i.exec(path)?.[0] ?? "";
  const out = [];
  for (const part of path.slice(root.length).split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return root + out.join("/");
}

// The folder in front of the person, or null when it's on another machine.
export function currentFolder() {
  const space = spaces().find((s) => s.active);
  if (space?.machine) return null;
  const f = focused();
  const pane = panes().find((p) => p.pane === f?.pane);
  // A viewer opened beside a terminal has the focus but no folder: use the terminal's.
  const beside = pane && !pane.terminal ? panes().find((p) => p.tab === pane.tab && p.terminal) : null;
  return pane?.cwd || beside?.cwd || f?.cwd || space?.folder || null;
}

// Files under `root` with one of `extensions`, as paths relative to it.
export async function findFiles(root, extensions) {
  const wanted = new RegExp(`\\.(${extensions.join("|")})$`, "i");
  const git = await exec("git", ["-c", "core.fsmonitor=false", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root }).catch(() => null);
  let found;
  if (git?.code === 0) {
    found = git.stdout.split("\0");
  } else if (nativeWindows()) {
    const r = await powershell(`
      $root = ${psQuote(root)}; $n = 0
      $queue = [System.Collections.Generic.Queue[object]]::new(); $queue.Enqueue(@($root, '', 0))
      while ($queue.Count -and $n -lt ${MAX_FILES}) {
        $dir, $rel, $depth = $queue.Dequeue()
        foreach ($e in Get-ChildItem -LiteralPath $dir -ErrorAction SilentlyContinue) {
          if ($e.PSIsContainer) {
            if ($depth -lt 4 -and -not $e.LinkType -and $e.Name -notlike '.*' -and $e.Name -notin ${SKIP.map(psQuote).join(",")}) { $queue.Enqueue(@($e.FullName, "$rel$($e.Name)/", ($depth + 1))) }
          } elseif ($e.Extension -in ${extensions.map((e) => psQuote("." + e)).join(",")}) { "$rel$($e.Name)"; $n++ }
        }
      }`);
    if (r.code !== 0) throw new Error(r.stderr.trim() || "Cannot list this folder");
    found = r.stdout.split(/\r?\n/);
  } else {
    const prune = SKIP.flatMap((name) => ["-name", name, "-o"]);
    const r = await exec("find", [".", "-maxdepth", "5", "(", ...prune, "-name", ".?*", ")", "-prune", "-o", "-type", "f", "-print0"], { cwd: root });
    found = r.stdout.split("\0").map((p) => p.replace(/^\.\//, ""));
  }
  const depth = (p) => p.split("/").length;
  return [...new Set(found)].filter((p) => wanted.test(p))
    .sort((a, b) => depth(a) - depth(b) || a.localeCompare(b)).slice(0, MAX_FILES);
}

// Shows a file in its folder. Never opens it: a link in a document could name a program.
export function reveal(path) {
  if (nativeWindows()) return exec("explorer.exe", [`/select,${path.replace(/\//g, "\\")}`]);
  return exec("xdg-open", [parentOf(path)]);
}

// Opens `file` beside the terminal it was clicked in, in the viewer already
// open in that tab when there is one.
export function openBeside(mod, file, source) {
  const key = `${mod}.views`, views = shared(key) ?? {}, tab = source.tab;
  const open = new Set(panes().filter((p) => p.mod === mod).map((p) => p.tab));
  const kept = Object.fromEntries(Object.entries(views).filter(([t]) => open.has(t)));
  const stamp = Date.now();
  if (tab && kept[tab]) {
    setShared(key, { ...kept, [tab]: { ...kept[tab], file, stamp } });
    return;
  }
  const view = `v${stamp.toString(36)}`;
  if (tab) setShared(key, { ...kept, [tab]: { view, file, stamp } });
  if (source.pane) run("pane.split", { direction: "right", pane: source.pane, mod, props: { file, view } });
  else run("tab.new", { mod, name: baseName(file), props: { file, view } });
}

// Opens an HTML file in the default browser.
export async function openInBrowser(file) {
  try {
    const r = nativeWindows() ? await powershell(`[void][Diagnostics.Process]::Start(${psQuote(file.replace(/\//g, "\\"))})`)
      : await exec("xdg-open", [file]);
    if (r.code !== 0) throw new Error(r.stderr.trim());
  } catch (e) {
    notify({ title: `Couldn't open ${baseName(file)}`, body: String(e?.message ?? e).slice(0, 200), level: "error" });
  }
}

// What openBeside last asked of the viewer opened with `view`, or null.
export function asked(mod, view) {
  return view ? Object.values(shared(`${mod}.views`) ?? {}).find((v) => v.view === view) ?? null : null;
}

export function button(id, label, onClick, { active = false, tip } = {}) {
  const t = theme();
  return h_flex().id(id).h(24).px(8).flex_none().items_center().rounded(6).text_size(12).cursor_pointer()
    .text_color(active ? t.foreground : t.muted).when(active, (el) => el.bg(t.selected))
    .hover((s) => s.bg(t.hover)).when(Boolean(tip), (el) => el.tooltip(tip))
    .on_click(onClick).child(label);
}

export function message(text) {
  return div().p(20).text_size(13).text_color(theme().muted).child(text);
}

// The page before a file is chosen: what's in this folder, and Browse.
export function filePage({ input, root, files, error, onOpen, onBrowse }) {
  const t = theme(), query = input.value().trim().toLowerCase();
  const shown = (files ?? []).filter((f) => f.toLowerCase().includes(query)).slice(0, 200);
  return v_flex().flex_1().min_h(0)
    .child(h_flex().p(10).gap(8).items_center().flex_none()
      .child(Input.new(input).flex_1().h(32).px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13).text_color(t.foreground))
      .child(button("browse", "Browse…", onBrowse)))
    .child(v_flex().id("file-list").flex_1().min_h(0).overflow_y_scrollbar().px(6).pb(8)
      .children(shown.map((file) => {
        const at = file.lastIndexOf("/") + 1;
        return h_flex().id(`open-${file}`).h(30).px(10).gap(8).flex_none().items_center().rounded(7).cursor_pointer()
          .hover((s) => s.bg(t.hover)).on_click((_e, cx) => onOpen(`${slashes(root)}/${file}`, cx))
          .child(div().flex_none().text_size(13).text_color(t.foreground).child(file.slice(at)))
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(file.slice(0, at)));
      }))
      .when(!shown.length, (el) => el.child(message(error || (!root ? "No local folder here. Use Browse…" : !files ? "Looking for files…" : query ? "Nothing matches" : "No matching files in this folder. Use Browse…")))));
}

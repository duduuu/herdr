// Connects the mods to the person's own layouts (run by install.ps1):
// - builds files-viewer from Herdr's Files panel, which opens files in the viewer beside the terminal
//   and .html in the browser
// - builds changes-space from Herdr's Changes panel; both panels stay in the space's folder
// - puts them in the place of files and changes, and adds the viewers' link handlers and the scheduler
// - builds sheet-tabs-sessions from Herdr's tab bar, with a Sessions button beside Files and
//   Changes, and adds the sessions panel to the layouts that use that tab bar
// Safe to run again: after a Herdr update it rebuilds from the new panel, and
// after a Herdr Pets install it repairs the layout that install wrote anew.
const fs = require("fs");
const path = require("path");

const SHIPPED = ["main", "terminals", "win98"]; // Herdr replaces these on every start
const VIEWERS = ["html-viewer", "md-viewer"];
const FLOAT = { id: "automations-scheduler", content: { mod: "automations", props: { part: "scheduler" } }, edge: "bottom", align: "end" };

function replaceOnce(text, target, replacement) {
  if (text.split(target).length !== 2) throw new Error(`Herdr's panels have changed; update setup-layout.js. Looked for: ${target}`);
  return text.replace(target, () => replacement);
}

// Herdr's panels follow the focused terminal. These follow the space's first one, which also names the space.
function followSpace(text) {
  text = replaceOnce(text, ", f = focused();\n  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;",
    ";\n  const pane = space && panes().find(p => p.terminal && p.cwd && space.tabs.some(t => t.id === p.tab));");
  text = replaceOnce(text, 'const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;', "const on = space?.machine ?? null;");
  return replaceOnce(text, "cwd: pane?.cwd || f?.cwd || space?.folder", "cwd: pane?.cwd || space?.folder");
}

const patchChanges = (source) => followSpace(source.replace(/\r\n/g, "\n"));

function patchFiles(source) {
  let text = followSpace(source.replace(/\r\n/g, "\n"));
  text = replaceOnce(text, "\nfunction location() {", `
import { openBeside, openInBrowser } from "./viewer.js";

function location() {`);
  text = replaceOnce(text, "entry.dir ? this.toggle(path, cx) : this.show(path, cx)", "entry.dir ? this.toggle(path, cx) : this.openFile(path, cx)");
  return replaceOnce(text, "\n  show(path, cx) {", `
  openFile(path, cx) {
    if (this.on) return this.show(path, cx); // the viewer reads this computer's files only
    if (/\\.html?$/i.test(path)) return openInBrowser(under(this.root, path));
    const f = focused();
    openBeside("md-viewer", under(this.root, path), f?.pane ? { pane: f.pane, tab: f.tab } : {});
  }

  show(path, cx) {`);
}

function patchTabs(source) {
  let text = source.replace(/\r\n/g, "\n");
  text = replaceOnce(text, 'const enabled = shared("workspace.panels") ?? ["files", "changes"];', 'const enabled = [...(shared("workspace.panels") ?? ["files", "changes"]), "sessions"];');
  text = replaceOnce(text, '(enabled.includes("changes") ? 86 : 0);', '(enabled.includes("changes") ? 86 : 0) + 88;');
  text = replaceOnce(text, 'panel === "files" || panel === "changes").length', '["files", "changes", "sessions"].includes(panel)).length');
  const changes = '.when(panelIcons && enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))';
  return replaceOnce(text, changes, `${changes}
        .when(panelIcons, el => el.child(panelButton("sessions", "Sessions", "mods/sessions/sessions.svg")))`);
}

const nodes = (node) => [node, ...(node.children ?? []).flatMap(nodes)];

// The panel and its button only work together: both or neither.
function addSessions(all) {
  const tabs = all.filter((n) => ["sheet-tabs", "sheet-tabs-sessions"].includes(n.content?.mod));
  const body = all.find((n) => n.id === "panel-body" && n.type === "stack");
  if (!tabs.length || !body) return;
  for (const bar of tabs) bar.content.mod = "sheet-tabs-sessions";
  if (!body.children.some((n) => n.id === "sessions")) body.children.push({ id: "sessions", type: "block", content: { mod: "sessions", props: { bare: true } } });
}

// Returns whether the layout changed. Only layouts with a Files panel are touched.
function patchLayout(layout, { sessions = false } = {}) {
  const before = JSON.stringify(layout), all = nodes(layout);
  const panels = all.filter((n) => ["files", "files-viewer"].includes(n.content?.mod));
  if (!panels.length) return false;
  for (const panel of panels) panel.content.mod = "files-viewer";
  for (const n of all) if (n.content?.mod === "changes") n.content.mod = "changes-space";
  if (sessions) addSessions(all);
  const links = layout.link_handlers ?? [];
  layout.link_handlers = [...links, ...VIEWERS.filter((v) => !links.includes(v))];
  if (!all.some((n) => n.floating?.some((f) => f.content?.mod === "automations"))) layout.floating = [...(layout.floating ?? []), FLOAT];
  return JSON.stringify(layout) !== before;
}

function main(appHome) {
  const mods = path.join(appHome, "mods"), layouts = path.join(appHome, "layouts"), to = path.join(mods, "files-viewer");
  const main = patchFiles(fs.readFileSync(path.join(mods, "files", "main.js"), "utf8"));
  fs.mkdirSync(to, { recursive: true });
  fs.copyFileSync(path.join(mods, "md-viewer", "viewer.js"), path.join(to, "viewer.js"));
  fs.writeFileSync(path.join(to, "mod.json"), '{ "place": "none", "title": "Files" }\n');
  fs.writeFileSync(path.join(to, "main.js"), main);
  console.log(`Installed files-viewer -> ${to}`);

  const changes = path.join(mods, "changes-space");
  const changesMain = patchChanges(fs.readFileSync(path.join(mods, "changes", "main.js"), "utf8"));
  fs.mkdirSync(changes, { recursive: true });
  fs.writeFileSync(path.join(changes, "mod.json"), '{ "place": "none", "title": "Changes" }\n');
  fs.writeFileSync(path.join(changes, "main.js"), changesMain);
  console.log(`Installed changes-space -> ${changes}`);

  const sessions = fs.existsSync(path.join(mods, "sessions", "main.js"));
  if (sessions) {
    const from = path.join(mods, "sheet-tabs"), bar = path.join(mods, "sheet-tabs-sessions");
    const tabs = patchTabs(fs.readFileSync(path.join(from, "main.js"), "utf8"));
    fs.mkdirSync(bar, { recursive: true });
    for (const f of fs.readdirSync(from)) if (f.endsWith(".js") && f !== "main.js") fs.copyFileSync(path.join(from, f), path.join(bar, f));
    fs.writeFileSync(path.join(bar, "mod.json"), '{ "place": "none", "title": "Sheet tabs with Sessions" }\n');
    fs.writeFileSync(path.join(bar, "main.js"), tabs);
    console.log(`Installed sheet-tabs-sessions -> ${bar}`);
  }

  for (const file of fs.readdirSync(layouts)) {
    const name = path.basename(file, ".json");
    if (!file.endsWith(".json") || SHIPPED.includes(name)) continue;
    const at = path.join(layouts, file), layout = JSON.parse(fs.readFileSync(at, "utf8"));
    if (!patchLayout(layout, { sessions })) continue;
    fs.writeFileSync(`${at}.new`, `${JSON.stringify(layout, null, 2)}\n`);
    fs.renameSync(`${at}.new`, at);
    console.log(`Connected the layout ${name}`);
  }
}

module.exports = { patchChanges, patchFiles, patchLayout, patchTabs };
if (require.main === module) main(process.argv[2]);

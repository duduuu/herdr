// Connects the mods to the person's own layouts (run by install.ps1):
// - builds files-viewer from Herdr's Files panel, which opens files in the viewer beside the terminal
//   and .html in the browser
// - puts it in the place of files, and adds the viewers' link handlers and the scheduler
// Safe to run again: after a Herdr update it rebuilds from the new panel, and
// after a Herdr Pets install it repairs the layout that install wrote anew.
const fs = require("fs");
const path = require("path");

const SHIPPED = ["main", "terminals", "win98"]; // Herdr replaces these on every start
const VIEWERS = ["html-viewer", "md-viewer"];
const FLOAT = { id: "automations-scheduler", content: { mod: "automations", props: { part: "scheduler" } }, edge: "bottom", align: "end" };

function replaceOnce(text, target, replacement) {
  if (text.split(target).length !== 2) throw new Error(`Herdr's Files panel has changed; update setup-layout.js. Looked for: ${target}`);
  return text.replace(target, () => replacement);
}

function patchFiles(source) {
  let text = source.replace(/\r\n/g, "\n");
  text = replaceOnce(text, "\nfunction location() {", `
import { openBeside, openInBrowser } from "./viewer.js";

// A viewer has no folder of its own: keep showing that of the terminal beside it.
let lastTerminal = null;
function folderPane(f) {
  const all = panes(), pane = all.find(p => p.pane === f.pane);
  if (pane?.terminal) lastTerminal = pane.pane;
  if (!pane || pane.terminal) return pane;
  return all.find(p => p.pane === lastTerminal && p.tab === f.tab) ?? all.find(p => p.tab === f.tab && p.terminal) ?? pane;
}

function location() {`);
  text = replaceOnce(text, "const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;", "const pane = f?.pane ? folderPane(f) : null;");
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

const nodes = (node) => [node, ...(node.children ?? []).flatMap(nodes)];

// Returns whether the layout changed. Only layouts with a Files panel are touched.
function patchLayout(layout) {
  const before = JSON.stringify(layout), all = nodes(layout);
  const panels = all.filter((n) => ["files", "files-viewer"].includes(n.content?.mod));
  if (!panels.length) return false;
  for (const panel of panels) panel.content.mod = "files-viewer";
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

  for (const file of fs.readdirSync(layouts)) {
    const name = path.basename(file, ".json");
    if (!file.endsWith(".json") || SHIPPED.includes(name)) continue;
    const at = path.join(layouts, file), layout = JSON.parse(fs.readFileSync(at, "utf8"));
    if (!patchLayout(layout)) continue;
    fs.writeFileSync(`${at}.new`, `${JSON.stringify(layout, null, 2)}\n`);
    fs.renameSync(`${at}.new`, at);
    console.log(`Connected the layout ${name}`);
  }
}

module.exports = { patchFiles, patchLayout };
if (require.main === module) main(process.argv[2]);

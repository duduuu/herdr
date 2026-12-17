// Clones Herdr's shipped sheet-side mod and main layout into personal "herdr-pets" variants:
// - Syncs agent icons ONLY in the Agents sidebar with each terminal's desktop pet.
// - Keeps the top tab bar (sheet-tabs) and pane headers (sheet-pane) using Herdr's normal icons.
// - Adds an in-app Pets Settings button right next to the Settings gear in the sidebar footer.

const fs = require("fs");
const path = require("path");

const herdrHome = process.argv[2];
const petModSrc = process.argv[3];

if (!herdrHome || !petModSrc) {
  console.error("Usage: node install-herdr-layout.js <herdrAppHome> <petModSrc>");
  process.exit(1);
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.endsWith(".d.ts") || entry.name === "jsconfig.json") {
      continue;
    }
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function readText(p) {
  return fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
}

function replaceOrThrow(content, target, replacement, label) {
  if (!content.includes(target)) {
    throw new Error(`Patch failed (${label}): target not found -> ${target.slice(0, 80)}`);
  }
  return content.split(target).join(replacement);
}

function ensureHerdrImport(content, symbol) {
  const re = /import\s*\{([^}]+)\}\s*from\s*"herdr";/;
  const m = content.match(re);
  if (!m) throw new Error(`Could not find herdr import for ${symbol}`);
  const items = m[1].split(",").map(s => s.trim()).filter(Boolean);
  if (items.includes(symbol)) return content;
  items.push(symbol);
  return content.replace(re, `import { ${items.join(", ")} } from "herdr";`);
}

const modsDir = path.join(herdrHome, "mods");
const layoutsDir = path.join(herdrHome, "layouts");
const petSyncFile = path.join(petModSrc, "pet-sync.js");

// 1. sheet-side-pets (Agents sidebar pet icon sync + footer Pets button)
const sideSrc = path.join(modsDir, "sheet-side");
const sideDst = path.join(modsDir, "sheet-side-pets");
copyDir(sideSrc, sideDst);
fs.copyFileSync(petSyncFile, path.join(sideDst, "pet-sync.js"));

{
  const p = path.join(sideDst, "spaces.js");
  let txt = readText(p);
  txt = txt.split('mod: "sheet-side"').join('mod: "sheet-side-pets"');
  fs.writeFileSync(p, txt, "utf8");
}

{
  const p = path.join(sideDst, "main.js");
  let txt = readText(p);
  txt = txt.split('mod: "sheet-side"').join('mod: "sheet-side-pets"');
  txt = 'import { startPetSettingsWatch, petIconPath } from "./pet-sync.js";\n' + txt;

  txt = replaceOrThrow(
    txt,
    "this.agents = new AgentList(cx, persist);",
    "this.agents = new AgentList(cx, persist);\n      if (persist) this.stopPetWatch = startPetSettingsWatch(cx, cx => cx.notify());",
    "sheet-side main.js watch"
  );

  txt = replaceOrThrow(
    txt,
    "  button(t, id, glyph, label, action) {",
    "  async close() {\n    if (this.stopPetWatch) this.stopPetWatch();\n  }\n\n  button(t, id, glyph, label, action) {",
    "sheet-side main.js close"
  );

  txt = replaceOrThrow(
    txt,
    'const settings = this.button(t, "sheet-settings", "settings", "Settings", () => run("app.settings"))',
    'const petsBtn = h_flex().id("sheet-pets-settings").size(26).flex_none().items_center().justify_center().rounded(7)\n' +
      '      .hover(s => s.bg(t.hover)).cursor_pointer().tooltip("Herdr Pets Settings")\n' +
      '      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())\n' +
      '      .on_click(() => openOverlay({ mod: "herdr-pets", kind: "dialog", width: 740, height: 540 }))\n' +
      '      .child(image(petIconPath("claude")).size(16));\n' +
      '    const settings = this.button(t, "sheet-settings", "settings", "Settings", () => run("app.settings"))',
    "sheet-side footer petsBtn"
  );

  txt = replaceOrThrow(
    txt,
    "      .child(settings);",
    "      .child(h_flex().gap(2).items_center().child(petsBtn).child(settings));",
    "sheet-side footer attach petsBtn"
  );

  fs.writeFileSync(p, txt, "utf8");
}

{
  const p = path.join(sideDst, "agents.js");
  let txt = readText(p);
  txt = ensureHerdrImport(txt, "openOverlay");
  txt = 'import { petIconPath, resolvePetKey } from "./pet-sync.js";\n' + txt;

  txt = replaceOrThrow(
    txt,
    "function appIcon(program, size, t) {\n" +
      "  if (!program?.icon) return null;\n" +
      "  return program.tint\n" +
      "    ? svg(program.icon).size(size).flex_none().text_color(t.foreground)\n" +
      "    : image(program.icon).size(size).flex_none();\n" +
      "}",
    "function appIcon(program, size, t) {\n" +
      "  if (!program?.icon) return null;\n" +
      "  return program.tint\n" +
      "    ? svg(program.icon).size(size).flex_none().text_color(t.foreground)\n" +
      "    : image(program.icon).size(size).flex_none();\n" +
      "}\n\n" +
      "function petOrAppIcon(address, app, program, title, size, t) {\n" +
      "  if (layoutOptions().pet_icons !== false && address && (program?.agent || app)) {\n" +
      "    return image(petIconPath(resolvePetKey(address, app, program?.key, title))).size(size + 3).flex_none();\n" +
      "  }\n" +
      "  return appIcon(program, size, t);\n" +
      "}",
    "sheet-side agents.js petOrAppIcon"
  );

  txt = replaceOrThrow(
    txt,
    "const pic = appIcon(a.program, 15, t);",
    "const pic = petOrAppIcon(a.address, a.app, a.program, a.title, 15, t);",
    "sheet-side agents.js row icon"
  );

  txt = replaceOrThrow(
    txt,
    "const pic = appIcon(k.program, 14, t);",
    "const pic = petOrAppIcon(k.address, k.app, k.program, k.title, 14, t);",
    "sheet-side agents.js subRow icon"
  );

  txt = replaceOrThrow(
    txt,
    "appIcon(a.program, 15, t)",
    "petOrAppIcon(a.address, a.app, a.program, a.title, 15, t)",
    "sheet-side agents.js rail icon"
  );

  txt = replaceOrThrow(
    txt,
    '      .on_click(() => run("pane.focus", { pane: a.pane }))',
    '      .on_click(() => run("pane.focus", { pane: a.pane }))\n' +
      '      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "herdr-pets", kind: "dialog", width: 740, height: 540, props: { tab: "agents", agent: a.address } }); })',
    "sheet-side agents.js right-click"
  );

  fs.writeFileSync(p, txt, "utf8");
}

// Clean up unused tab/pane pet mods if present from earlier version
for (const oldMod of ["sheet-tabs-pets", "sheet-pane-pets"]) {
  const dir = path.join(modsDir, oldMod);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// 2. layouts/herdr-pets.json — only sheet-side uses sheet-side-pets; tabs & pane headers stay stock!
const mainLayoutPath = path.join(layoutsDir, "main.json");
const petsLayoutPath = path.join(layoutsDir, "herdr-pets.json");
const layoutObj = JSON.parse(readText(mainLayoutPath));
layoutObj.title = "Herdr (Pets)";
layoutObj.options = {
  pet_icons: {
    kind: "switch",
    label: "Sync Agents sidebar icons with pets",
    description: "Show each terminal's current desktop pet in the Agents sidebar.",
    default: true,
  },
  ...(layoutObj.options || {}),
};

let layoutJson = JSON.stringify(layoutObj, null, 2);
layoutJson = layoutJson.split('"mod": "sheet-side"').join('"mod": "sheet-side-pets"');
fs.writeFileSync(petsLayoutPath, layoutJson, "utf8");

console.log("Installed herdr-pets layout (Agents sidebar only) successfully.");

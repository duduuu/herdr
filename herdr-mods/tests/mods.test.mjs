// node --test herdr-mods/tests
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

// The mod folders have no package.json, so load their modules as text.
const load = (path) => import(`data:text/javascript,${encodeURIComponent(readFileSync(new URL(`../mods/${path}`, import.meta.url), "utf8"))}`);
const { parse, slug } = await load("md-viewer/markdown.js");
const { isMarkdown, languageOf } = await load("md-viewer/language.js");
const { nextRun, describe, valid, when } = await load("automations/schedule.js");
const { patchFiles, patchLayout } = createRequire(import.meta.url)("../setup-layout.js");
const cli = createRequire(import.meta.url)("../mods/automations/cli.cjs");
const at = (...parts) => new Date(...parts).getTime();

test("both viewers carry the same viewer.js", () => {
  const read = (mod) => readFileSync(new URL(`../mods/${mod}/viewer.js`, import.meta.url), "utf8");
  assert.equal(read("md-viewer"), read("html-viewer"));
});

test("a document is cut at headings and local images", () => {
  const { pieces, headings } = parse("intro\n\n# One\ntext\n\n![a b](<img/a b.png>)\n\n## Two [x](y.md)\nend");
  assert.deepEqual(pieces.map((p) => p.type), ["text", "text", "image", "text"]);
  assert.equal(pieces[2].src, "img/a b.png");
  assert.deepEqual(headings.map((h) => [h.level, h.text, h.piece]), [[1, "One", 1], [2, "Two x", 3]]);
});

test("fences and HTML blocks stay whole; web images stay inline", () => {
  assert.equal(parse("```sh\n# not a heading\n```\n").headings.length, 0);
  assert.equal(parse("~~~\n```\n# no\n~~~\n# yes").headings.length, 1);
  assert.equal(parse("<details>\n\n# in\n\n</details>\n").pieces.length, 1);
  assert.equal(parse("![a](https://x.y/a.png)").pieces[0].type, "text");
});

test("reference links keep their definitions, front matter is code", () => {
  const { pieces } = parse("# A\n[go][1]\n# B\n[1]: https://x.y\n");
  assert.match(pieces[0].text, /\[1\]: https:\/\/x\.y/);
  assert.match(parse("---\ntitle: x\n---\n# A").pieces[0].text, /^```yaml\ntitle: x\n```$/);
});

test("anchors match GitHub's, repeated ones are numbered", () => {
  assert.equal(slug("설치 & `Run` it!"), "설치--run-it");
  assert.deepEqual(parse("# A\n# A").headings.map((h) => h.slug), ["a", "a-1"]);
});

test("a long document gets fewer, larger pieces", () => {
  const { pieces, headings } = parse(Array.from({ length: 1000 }, (_, i) => `### h${i}\ntext`).join("\n"));
  assert.ok(pieces.length <= 300);
  assert.equal(headings.length, 1000);
});

test("intervals keep their rhythm and skip what was missed", () => {
  const every = { kind: "every", minutes: 30 }, start = at(2026, 0, 5, 9, 0);
  assert.equal(nextRun(every, start), at(2026, 0, 5, 9, 30));
  assert.equal(nextRun(every, at(2026, 0, 5, 9, 30, 2), at(2026, 0, 5, 9, 30)), at(2026, 0, 5, 10, 0));
  assert.equal(nextRun(every, at(2026, 0, 5, 12, 10), at(2026, 0, 5, 9, 30)), at(2026, 0, 5, 12, 30));
});

test("times of day land on the chosen days", () => {
  const weekdays = { kind: "at", time: "09:00", days: [1, 2, 3, 4, 5] };
  const friday = at(2026, 0, 9, 9, 0);
  assert.equal(nextRun(weekdays, friday - 1), friday);
  assert.equal(nextRun(weekdays, friday), at(2026, 0, 12, 9, 0));
  assert.equal(nextRun({ kind: "at", time: "09:00", days: [5] }, friday), at(2026, 0, 16, 9, 0));
});

test("schedules are checked and read well", () => {
  assert.ok(!valid({ kind: "every", minutes: 0 }) && !valid({ kind: "every", minutes: NaN }) && !valid({ kind: "every", minutes: 1.5 }));
  assert.ok(!valid({ kind: "at", time: "24:00", days: [1] }) && !valid({ kind: "at", time: "09:00", days: [] }));
  assert.equal(describe({ kind: "every", minutes: 120 }), "Every 2 hours");
  assert.equal(describe({ kind: "at", time: "09:00", days: [5, 4, 3, 2, 1] }), "Weekdays at 09:00");
  assert.equal(describe({ kind: "at", time: "09:00", days: [0, 1] }), "Mon, Sun at 09:00");
  assert.equal(when(at(2026, 0, 6, 9, 5), at(2026, 0, 5, 23, 0)), "tomorrow 09:05");
});

test("files find the syntax that colors them", () => {
  const cases = { "a/package.json": "json", "tsconfig.jsonc": "json", "C:\\x\\App.TSX": "js", "Cargo.toml": "python", "Cargo.lock": "python",
    ".env.local": "properties", Dockerfile: "bash", Makefile: "makefile", "x.yml": "yml", "main.rs": "rs", ".gitignore": "bash" };
  for (const [file, language] of Object.entries(cases)) assert.equal(languageOf(file), language, file);
  assert.ok(isMarkdown("a/README.MD") && !isMarkdown("a/md") && !isMarkdown("x.json"));
});

test("the Files panel of this Herdr can be patched", () => {
  const text = patchFiles(readFileSync(new URL("../../herdr-app/defaults/mods/files/main.js", import.meta.url), "utf8"));
  assert.match(text, /this\.openFile\(path, cx\)/);
  assert.throws(() => patchFiles("something else"), /has changed/);
});

test("a layout is connected once; one without a Files panel is left alone", () => {
  const layout = { id: "root", children: [{ id: "files", content: { mod: "files", props: { bare: true } } }], link_handlers: ["mine"] };
  assert.ok(patchLayout(layout));
  assert.deepEqual(layout.children[0].content, { mod: "files-viewer", props: { bare: true } });
  assert.deepEqual(layout.link_handlers, ["mine", "html-viewer", "md-viewer"]);
  assert.equal(layout.floating.length, 1);
  assert.ok(!patchLayout(layout));
  assert.ok(!patchLayout({ id: "root", children: [] }));
});

test("the automations command reads what an agent writes", () => {
  const here = process.cwd();
  assert.deepEqual(cli.parse(["add", "--name", "아침 보고", "--agent", "claude", "--at", "9:00", "--days", "weekdays", "--prompt", "요약해줘", "--arg", "--model", "--arg", "sonnet"]),
    { action: "add", target: undefined, fields: { name: "아침 보고", agent: "claude", kind: "agent", text: "요약해줘", args: ["--model", "sonnet"], folder: here, schedule: { kind: "at", time: "09:00", days: [1, 2, 3, 4, 5] } } });
  assert.deepEqual(cli.parse(["edit", "x", "--every", "2h"]).fields, { schedule: { kind: "every", minutes: 120 } });
  assert.deepEqual(cli.parse(["edit", "x", "--days", "sun,Monday"]).fields, { schedule: { kind: "at", days: [0, 1] } });
  for (const bad of [[], ["nope"], ["edit", "x"], ["remove"], ["list", "--name", "x"], ["add", "two", "words"], ["edit", "x", "--every", "1d"], ["edit", "x", "--every", "1h", "--at", "09:00"],
    ["edit", "x", "--prompt", "a", "--command", "b"], ["edit", "x", "--name"], ["edit", "x", "--folder", "no/such/folder"], ["edit", "x", "--days", "someday"]]) {
    assert.throws(() => cli.parse(bad), Error, bad.join(" "));
  }
});

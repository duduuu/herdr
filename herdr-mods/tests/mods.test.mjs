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
const { ago, filterSessions, inFolder, messagesFrom, resumeArgv, sessionsFrom } = await load("sessions/records.js");
const { patchChanges, patchFiles, patchLayout, patchTabs } = createRequire(import.meta.url)("../setup-layout.js");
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
  assert.throws(() => patchFiles("something else"), /have changed/);
});

test("Files and Changes stay with the space's first terminal, whichever pane is focused", () => {
  const all = [{ pane: "v", mod: "md-viewer", tab: "a" }, { pane: "1", terminal: "t1", tab: "a", cwd: "/work" }, { pane: "2", terminal: "t2", tab: "b", cwd: "/other" }];
  for (const [mod, patch] of [["files", patchFiles], ["changes", patchChanges]]) {
    const text = patch(readFileSync(new URL(`../../herdr-app/defaults/mods/${mod}/main.js`, import.meta.url), "utf8"));
    const body = text.match(/\nfunction location\(\) \{[\s\S]*?\n\}\n/)[0];
    const at = (space, panes) => new Function("spaces", "panes", "focused", `${body} return location();`)(() => space ? [space] : [], () => panes, () => ({ pane: "2", tab: "b", cwd: "/other" }));
    const space = { id: "s", active: true, folder: "/made", machine: null, tabs: [{ id: "a" }, { id: "b" }] };
    assert.equal(at(space, all).cwd, "/work");
    assert.equal(at(space, []).cwd, "/made");
    assert.equal(at({ ...space, machine: "vps" }, all).on, "vps");
    assert.equal(at(null, all).cwd, undefined);
  }
  assert.throws(() => patchChanges("something else"), /have changed/);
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

test("the tab bar of this Herdr gets a Sessions button; the layout its panel, once", () => {
  const text = patchTabs(readFileSync(new URL("../../herdr-app/defaults/mods/sheet-tabs/main.js", import.meta.url), "utf8"));
  assert.match(text, /panelButton\("sessions"/);
  assert.throws(() => patchTabs("something else"), /have changed/);
  const layout = JSON.parse(readFileSync(new URL("../../herdr-app/defaults/layouts/main.json", import.meta.url), "utf8"));
  assert.ok(patchLayout(layout, { sessions: true }));
  assert.equal(JSON.stringify(layout).split('"mod":"sessions"').length, 2);
  assert.ok(JSON.stringify(layout).includes('"mod":"sheet-tabs-sessions"'));
  assert.ok(JSON.stringify(layout).includes('"mod":"changes-space"') && !JSON.stringify(layout).includes('"mod":"changes"'));
  assert.ok(!patchLayout(layout, { sessions: true }));
});

const ID = "11111111-2222-3333-4444-555555555555";
const claude = (extra) => JSON.stringify({ type: "user", message: { role: "user", content: 'fix "it"\nplease' }, entrypoint: "cli", cwd: "C:\\code\\한글", sessionId: ID, ...extra });

test("each agent's records become sessions", () => {
  const { sessions } = sessionsFrom([
    `F\tclaude\t500\t9\tC:\\h\\p\\${ID}.jsonl`, `H\t{"type":"mode"}`, `H\t${claude()}`, `H\t{"type":"ai-title","aiTitle":"Fix it","sessionId":"x"}`,
    `F\tcodex\t400\t9\tC:\\h\\rollout-2026-01-01T00-00-00-${ID}.jsonl`,
    `H\t${JSON.stringify({ type: "session_meta", payload: { id: ID, cwd: "/w/app", originator: "codex-tui", source: "cli" } })}`,
    `H\t${JSON.stringify({ type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "hello" }] } })}`,
    `I\t{"id":"${ID}","thread_name":"Greeting"}`,
    `F\tpi\t300\t9\t/h/x.jsonl`, `H\t{"type":"session","version":3,"id":"pi-1","cwd":"/w/pi"}`,
    `H\t{"type":"message","message":{"role":"user","content":"look"}}`, `H\t{"type":"session_info","id":"k","name":"Named"}`,
    `O\t[{"id":"ses_1","title":"Open","directory":"/w/oc","time":600}]`,
  ].join("\r\n"));
  assert.deepEqual(sessions.map((s) => [s.agent, s.id, s.title, s.prompt, s.folder]), [
    ["opencode", "ses_1", "Open", null, "/w/oc"],
    ["claude", ID, "Fix it", 'fix "it" please', "C:\\code\\한글"],
    ["codex", ID, "Greeting", "hello", "/w/app"],
    ["pi", "pi-1", "Named", "look", "/w/pi"],
  ]);
});

test("unchanged files keep what was read; deleted ones go; cut lines still read", () => {
  const file = `F\tclaude\t5\t9\t/a/${ID}.jsonl`;
  const { sessions } = sessionsFrom(`${file}\nH\t${claude()}`);
  assert.equal(sessionsFrom(file, sessions).sessions[0].prompt, 'fix "it" please');
  assert.equal(sessionsFrom("", sessions).sessions.length, 0);
  const long = claude({ message: { role: "user", content: "x".repeat(9000) } });
  const cut = sessionsFrom(`${file}\nH\t${long.slice(0, 4000)} ... ${long.slice(-2000)}`).sessions[0];
  assert.equal(cut.prompt.length, 300);
  assert.equal(cut.folder, "C:\\code\\한글");
});

test("a space lists its folder and below; scripted runs only when asked", () => {
  assert.ok(inFolder("c:\\Code\\app\\src", "C:/code/app/"));
  assert.ok(!inFolder("C:\\code\\app2", "C:\\code\\app"));
  assert.ok(!inFolder("/W/app", "/w/app"));
  const all = [{ agent: "pi", folder: "/w/a", title: "One" }, { agent: "claude", folder: "/w/b", prompt: "two", auto: true }];
  assert.equal(filterSessions(all, { root: "/w", query: "", auto: false }).length, 1);
  assert.equal(filterSessions(all, { query: "TWO", auto: true }).length, 1);
  assert.equal(filterSessions(all, { root: "/x", query: "", auto: true }).length, 0);
});

test("a conversation shows the person's and the agent's words only", () => {
  const { messages, dropped } = messagesFrom([
    `M\t${claude()}`, `M\t${JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "a" }, { type: "tool_use" }] } })}`,
    `M\t${JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "b" }] } })}`,
    `M\t${claude({ message: { role: "user", content: "<command-name>x</command-name>" } })}`, "M\t{broken", "D\t3"].join("\n"));
  assert.deepEqual(messages, [{ role: "user", text: 'fix "it"\nplease' }, { role: "assistant", text: "a\n\nb" }]);
  assert.equal(dropped, 3);
});

test("sessions resume with each agent's own flags", () => {
  assert.deepEqual(resumeArgv({ agent: "codex", id: "i" }, ["codex", "--no-daemon"]), ["codex", "--no-daemon", "resume", "i"]);
  assert.deepEqual(resumeArgv({ agent: "claude", id: "i" }), ["claude", "--resume", "i"]);
  assert.deepEqual(resumeArgv({ agent: "pi", id: "i", path: "/p.jsonl" }), ["pi", "--session", "/p.jsonl"]);
  assert.equal(ago(0, 3 * 3600000), "3h");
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

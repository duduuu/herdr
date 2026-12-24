// Manage Herdr's automations from a terminal. For agents: SKILL.md says how.
// Runs in Node, not in Herdr; the scheduler in the open window does the work
// (requests.js).
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const USAGE = `Usage: node cli.cjs <command>
  list                      every automation, when it runs next, how it last went
  show <id|name>
  runs [id|name]            the latest runs and their output
  add <options>
  edit <id|name> <options>  only what is given changes
  enable | disable | remove | run <id|name>

Options:
  --name <text>
  --prompt <text> | --prompt-file <file>   what an agent is told
  --command <text>          or: a command, run in PowerShell (sh on Linux), 10 minutes at most
  --agent <key>             which agent takes the prompt, e.g. claude, codex
  --folder <path>           where it works (add: this folder if left out)
  --every <30m|2h>          or: --at <HH:MM> [--days daily|weekdays|weekends|mon,wed,fri]
  --session <new|replace|same>  new tab each run | also close the last one | same conversation
  --arg <text>              passed to the agent's program; repeat for more, --no-args clears
  --if-missed <skip|run>    when Herdr was closed at the time: skip it, or run once later`;

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const GROUPS = { daily: [0, 1, 2, 3, 4, 5, 6], weekdays: [1, 2, 3, 4, 5], weekends: [0, 6] };
const TARGET = { list: "none", add: "none", runs: "optional", show: "needed", edit: "needed", enable: "needed", disable: "needed", remove: "needed", run: "needed" };

function parseDays(text) {
  const group = GROUPS[text.toLowerCase()];
  if (group) return group;
  return [...new Set(text.toLowerCase().split(",").map((day) => {
    const at = DAYS.indexOf(day.trim().slice(0, 3));
    if (at < 0) throw new Error(`Unknown day "${day}": use mon,tue,wed,thu,fri,sat,sun`);
    return at;
  }))];
}

function parse(argv, cwd = process.cwd()) {
  const [action, ...rest] = argv, fields = {}, given = new Set();
  if (!TARGET[action]) throw new Error(action ? `Unknown command "${action}"` : "No command");
  let target, at, days;
  const set = (key, value) => { fields[key] = value; };
  const kind = (value, text) => {
    if (fields.kind) throw new Error("Give one of --prompt, --prompt-file and --command");
    Object.assign(fields, { kind: value, text: text.trim() });
  };
  for (let i = 0; i < rest.length; i++) {
    const option = rest[i];
    if (!option.startsWith("--")) {
      if (target !== undefined) throw new Error(`Unexpected "${option}": put quotes around text with spaces`);
      target = option;
      continue;
    }
    if (option !== "--arg" && given.has(option)) throw new Error(`${option} is given twice`);
    given.add(option);
    if (option === "--no-args") { set("args", []); continue; }
    const value = rest[++i];
    if (value === undefined) throw new Error(`${option} needs a value`);
    if (option === "--name") set("name", value.trim());
    else if (option === "--prompt") kind("agent", value);
    else if (option === "--prompt-file") kind("agent", fs.readFileSync(path.resolve(cwd, value), "utf8").replace(/^\uFEFF/, ""));
    else if (option === "--command") kind("command", value);
    else if (option === "--agent") set("agent", value);
    else if (option === "--folder") set("folder", path.resolve(cwd, value));
    else if (option === "--every") {
      const m = /^(\d+)\s*(m|h)$/i.exec(value);
      if (!m) throw new Error("--every looks like 30m or 2h");
      set("schedule", { kind: "every", minutes: Number(m[1]) * (m[2].toLowerCase() === "h" ? 60 : 1) });
    } else if (option === "--at") {
      if (!/^\d{1,2}:\d{2}$/.test(value)) throw new Error("--at looks like 09:00");
      at = value.padStart(5, "0");
    } else if (option === "--days") days = parseDays(value);
    else if (option === "--session") {
      if (!["new", "replace", "same"].includes(value)) throw new Error("--session is new, replace or same");
      set("session", value);
    } else if (option === "--arg") set("args", [...(fields.args ?? []), value]);
    else if (option === "--if-missed") {
      if (!["skip", "run"].includes(value)) throw new Error("--if-missed is skip or run");
      set("catchUp", value === "run");
    } else throw new Error(`Unknown option ${option}`);
  }
  if (at || days) {
    if (fields.schedule) throw new Error("Give either --every or --at");
    fields.schedule = { kind: "at", ...(at && { time: at }), ...(days && { days }) };
  }
  if (TARGET[action] === "needed" && !target) throw new Error(`${action} needs an id or a name`);
  if (TARGET[action] === "none" && target) throw new Error(`Unexpected "${target}": put quotes around text with spaces`);
  if (!["add", "edit"].includes(action) && given.size) throw new Error(`${action} takes no options`);
  if (action === "edit" && !given.size) throw new Error("Nothing to change");
  if (action === "add") fields.folder ??= path.resolve(cwd);
  if (fields.folder && !(fs.existsSync(fields.folder) && fs.statSync(fields.folder).isDirectory())) throw new Error(`No folder ${fields.folder}`);
  return { action, target, fields };
}

function send(command, appHome) {
  const env = { ...process.env, HERDR_APP_HOME: appHome };
  const programs = ["herdr-app", process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "herdr-app", "herdr-app.exe")].filter(Boolean);
  for (const program of programs) {
    try {
      return `${execFileSync(program, ["do", command], { env, encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"], timeout: 15000 })}`;
    } catch (e) {
      if (e.code !== "ENOENT") return `${e.stdout ?? ""}${e.stderr ?? ""}` || e.message;
    }
  }
  throw new Error("herdr-app was not found");
}

function ask(request, appHome) {
  const folder = path.join(appHome, "data", "automations"), id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const from = path.join(folder, `${id}.request.json`), to = path.join(folder, `${id}.reply.json`);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(from, JSON.stringify(request));
  try {
    const sent = send(`automations.request-${id}`, appHome);
    if (!/"ok"\s*:\s*true/.test(sent)) throw new Error(`Herdr isn't open, or its layout has no automations scheduler. It said: ${sent.trim()}`);
    const until = Date.now() + 30000;
    while (!fs.existsSync(to)) {
      if (Date.now() > until) throw new Error("No answer: the automations scheduler isn't in Herdr's current layout. Nothing should have changed; check with list.");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
    const reply = JSON.parse(fs.readFileSync(to, "utf8"));
    if (reply.error) throw new Error(reply.error);
    return reply.ok;
  } finally {
    fs.rmSync(from, { force: true });
    fs.rmSync(to, { force: true });
  }
}

function main(argv) {
  if (!argv.length || ["help", "--help", "-h"].includes(argv[0])) return console.log(USAGE);
  try {
    // This file is in <app home>/mods/automations.
    console.log(JSON.stringify(ask(parse(argv), path.resolve(__dirname, "..", "..")), null, 2));
  } catch (e) {
    console.error(`Error: ${e.message}`);
    process.exitCode = 1;
  }
}

module.exports = { parse };
if (require.main === module) main(process.argv.slice(2));

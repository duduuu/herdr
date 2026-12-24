// Starts what is due and follows it to its end. Only the scheduler copy of the
// mod runs this: it lives as long as its layout shows, while closing the
// Automations dialog would cancel whatever the dialog had started.
import { agents, exec, hc, notify, panes, run as command, settings, spaces, terminals, window } from "herdr";
import { nextRun } from "./schedule.js";
import { addRun, list, newId, runs, setState, state, updateRun } from "./store.js";

// Later than this, a run was missed: Herdr was closed or the computer asleep.
const LATE = 2 * 60000;
const COMMAND_LIMIT = 10 * 60000;
const ACTIVE = ["starting", "running", "working", "blocked"];
const live = new Set(); // runs this copy of the code has a task for

export const isActive = (run) => ACTIVE.includes(run.status);

export function tick(cx) {
  follow();
  const now = Date.now(), all = list(), times = state();
  for (const automation of all) {
    const time = times[automation.id];
    if (time?.now) {
      setState(automation.id, automation.enabled ? { next: time.next ?? nextRun(automation.schedule, now) } : null);
      start(automation, true, cx);
      continue;
    }
    if (!automation.enabled) continue;
    if (!time?.next) {
      setState(automation.id, { next: nextRun(automation.schedule, now) });
      continue;
    }
    if (time.next > now) continue;
    // The next time is set before anything starts, so no run starts twice.
    setState(automation.id, { next: nextRun(automation.schedule, now, time.next) });
    if (now - time.next > LATE && !automation.catchUp) record(automation, "missed", "Herdr was closed or the computer was asleep");
    else start(automation, false, cx);
  }
}

function record(automation, status, detail = "", more = {}) {
  const run = { id: newId(), automation: automation.id, name: automation.name, at: Date.now(), status, detail, ...more };
  addRun(run);
  return run;
}

function start(automation, manual, cx) {
  const previous = runs().find((r) => r.automation === automation.id && (r.terminal || isActive(r)));
  if (previous && isActive(previous)) {
    record(automation, "skipped", "The previous run hasn't finished", { manual });
    return;
  }
  const run = record(automation, automation.kind === "command" ? "running" : "starting", "", { manual });
  live.add(run.id);
  cx.spawn(async () => {
    try {
      if (automation.kind === "command") await runCommand(automation, run);
      else await runAgent(automation, run, previous, cx);
    } catch (e) {
      fail(run, String(e?.message ?? e));
    } finally {
      live.delete(run.id);
    }
  });
}

function fail(run, detail) {
  updateRun(run.id, { status: "failed", detail: detail.slice(-1500), end: Date.now() });
  notify({ title: `${run.name} failed`, body: detail.trim().split("\n").pop(), level: "error", action: { name: "mod.open", args: { name: "automations" } } });
}

async function runCommand(automation, run) {
  const windows = window()?.platform === "windows" && !settings()?.wsl;
  const [program, args] = windows
    ? ["powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n${automation.text}\nif ($LASTEXITCODE) { exit $LASTEXITCODE }`]]
    : ["sh", ["-lc", automation.text]];
  const r = await exec(program, args, { cwd: automation.folder, timeout: COMMAND_LIMIT });
  const output = `${r.stdout}${r.stderr}`.trim();
  if (r.code) fail(run, `${output}\nExit code ${r.code}`.trim());
  else updateRun(run.id, { status: "done", detail: output.slice(-1500), end: Date.now() });
}

const samePath = (a, b) => {
  const plain = (p) => {
    const path = (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
    return window()?.platform === "windows" ? path.toLowerCase() : path;
  };
  return plain(a) === plain(b);
};

async function runAgent(automation, run, previous, cx) {
  const old = previous && agents().find((a) => a.address === previous.terminal);
  const idle = old && (old.status === "idle" || old.status === "done");
  if (automation.session === "same" && idle) {
    const r = await hc(["send", old.address, "--", automation.text]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || "Could not write to the agent");
    updateRun(run.id, { status: "working", terminal: old.address, tab: old.tab });
    return;
  }
  const known = new Set(spaces().flatMap((s) => s.tabs.map((t) => t.id)));
  const space = spaces().find((s) => !s.machine && samePath(s.folder, automation.folder));
  const what = { folder: automation.folder, argv: [...automation.agent.run, ...automation.args], task: automation.text, focus: false };
  if (space) command("tab.new", { ...what, space: space.id, name: automation.name });
  else command("space.new", { ...what, machine: "", tab: automation.name });

  // The command answers nothing here, so find the tab it made.
  let made = null;
  for (let i = 0; i < 60 && !made; i++) {
    await cx.sleep(250);
    const tab = spaces().flatMap((s) => s.tabs).find((t) => !known.has(t.id) && t.name === automation.name);
    made = tab && panes().find((p) => p.tab === tab.id && p.terminal);
  }
  if (!made) throw new Error("The agent's tab did not open");
  updateRun(run.id, { status: "working", terminal: made.terminal, tab: made.tab });

  if (automation.session === "replace" && idle) {
    const home = spaces().find((s) => s.tabs.some((t) => t.id === old.tab));
    const tab = home?.tabs.find((t) => t.id === old.tab);
    // Only a tab the person hasn't built on, and never a space's last one.
    if (tab?.panes === 1 && home.tabs.length > 1 && !tab.active) command("tab.close", { id: tab.id, confirmed: true });
  }
}

// Brings the runs up to date with what their agents report.
function follow() {
  const now = Date.now();
  for (const run of runs()) {
    if (!isActive(run) || live.has(run.id)) continue;
    if (!run.terminal) {
      updateRun(run.id, { status: "failed", detail: "Herdr closed while this was running", end: now });
      continue;
    }
    const agent = agents().find((a) => a.address === run.terminal), settled = now - run.at > 60000;
    if (agent) {
      // Until it takes the message, an agent still shows how its last turn ended.
      const busy = agent.status === "working" || agent.status === "blocked";
      if (busy && (agent.status !== run.status || !run.worked)) updateRun(run.id, { status: agent.status, worked: true });
      else if (!busy && (run.worked || settled)) updateRun(run.id, { status: "done", end: now });
    } else if (settled) {
      // Not before: a terminal, or the core itself, may have only just started.
      if (!terminals().some((t) => t.address === run.terminal && t.state === "live")) updateRun(run.id, { status: run.worked ? "done" : "failed", detail: "Its terminal was closed", end: now });
      else updateRun(run.id, { status: run.worked ? "done" : "started", detail: run.worked ? "" : "This agent doesn't report when it finishes", end: now });
    }
  }
}

// What cli.cjs asks on behalf of an agent. The CLI leaves a request file in
// data/automations and sends "request-<id>"; the scheduler copy answers in a
// second file. So changes go through the same code as the form's.
import { appHome, knownAgents, notify, readTextFile, writeTextFile } from "herdr";
import { describe, when } from "./schedule.js";
import { list, newId, problem, remove, runNow, runs, save, state } from "./store.js";

export async function answer(command) {
  const id = /^request-([a-z0-9]{1,40})$/.exec(command)?.[1];
  if (!id) return;
  const at = `${appHome()}/data/automations/${id}`;
  let reply;
  try {
    const text = await readTextFile(`${at}.request.json`);
    if (text === null) return; // given up on, or answered already
    reply = { ok: await handle(JSON.parse(text)) };
  } catch (e) {
    reply = { error: String(e?.message ?? e) };
  }
  await writeTextFile(`${at}.reply.json`, JSON.stringify(reply), null).catch(() => null);
}

function shown(a) {
  const next = a.enabled ? state()[a.id]?.next : null, last = runs().find((r) => r.automation === a.id);
  const { schedule, agent, ...rest } = a;
  return { ...rest, agent: agent?.name ?? null, when: describe(schedule), next: next ? when(next, Date.now()) : null,
    last: last ? { status: last.status, at: when(last.at, Date.now()) } : null };
}

function find(key) {
  const all = list(), byId = all.find((a) => a.id === key);
  if (byId) return byId;
  const named = all.filter((a) => a.name.toLowerCase() === String(key ?? "").trim().toLowerCase());
  if (named.length === 1) return named[0];
  throw new Error(named.length ? `Several automations are named "${key}": use an id from list` : `No automation "${key}": see list`);
}

async function findAgent(key) {
  const installed = (await knownAgents()).filter((a) => a.installed), wanted = String(key).toLowerCase();
  const agent = installed.find((a) => a.key.toLowerCase() === wanted) ?? installed.find((a) => a.name.toLowerCase() === wanted);
  if (!agent) throw new Error(`No installed agent "${key}". Installed: ${installed.map((a) => a.key).join(", ") || "none"}`);
  return { key: agent.key, name: agent.name, run: agent.run };
}

// Every field left out keeps what `old` has.
async function change(old, fields) {
  const { schedule, agent, ...plain } = fields;
  const a = { ...old, ...plain };
  if (schedule) {
    const before = old.schedule?.kind === "at" ? old.schedule : { days: [0, 1, 2, 3, 4, 5, 6] };
    a.schedule = schedule.kind === "every" ? schedule : { kind: "at", time: schedule.time ?? before.time, days: schedule.days ?? before.days };
  }
  if (a.kind === "command") Object.assign(a, { agent: null, args: [] });
  else if (agent) a.agent = await findAgent(agent);
  const wrong = problem(a);
  if (wrong) throw new Error(wrong);
  save(a);
  return a;
}

// The person may be looking elsewhere: what an agent changed is always said.
function tell(what, a) {
  notify({ title: `Automation ${what}: ${a.name}`, body: describe(a.schedule), action: { name: "mod.open", args: { name: "automations" } } });
}

async function handle({ action, target, fields }) {
  if (action === "list") return list().map(shown);
  if (action === "runs") {
    const id = target ? find(target).id : null;
    return runs().filter((r) => !id || r.automation === id).slice(0, 20)
      .map((r) => ({ name: r.name, status: r.status, at: when(r.at, Date.now()), manual: Boolean(r.manual), detail: r.detail, terminal: r.terminal ?? null }));
  }
  if (action === "add") {
    if (list().some((a) => a.name.toLowerCase() === fields.name?.toLowerCase())) throw new Error(`There is already an automation named "${fields.name}": edit it, or choose another name`);
    const a = await change({ id: newId(), enabled: true, kind: "agent", name: "", folder: "", text: "", agent: null, args: [], session: "new", catchUp: false, schedule: null }, fields);
    tell("added", a);
    return shown(a);
  }
  const a = find(target);
  if (action === "show") return shown(a);
  if (action === "edit") {
    const changed = await change(a, fields);
    tell("changed", changed);
    return shown(changed);
  }
  if (action === "enable" || action === "disable") {
    const changed = { ...a, enabled: action === "enable" };
    save(changed);
    tell(changed.enabled ? "turned on" : "turned off", changed);
    return shown(changed);
  }
  if (action === "remove") {
    remove(a.id);
    tell("deleted", a);
    return { deleted: a.name, id: a.id };
  }
  if (action === "run") {
    runNow(a.id);
    return { started: a.name, id: a.id };
  }
  throw new Error(`Unknown action ${action}`);
}

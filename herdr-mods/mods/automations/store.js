// What's kept, in Herdr's shared store (shared.json):
//   automations.list   the automations, as the form saves them
//   automations.state  { [id]: { next, now? } }: when each runs next, and "Run now" clicks
//   automations.runs   the latest runs, newest first
import { layout, setShared, shared } from "herdr";
import { nextRun, valid } from "./schedule.js";

const MAX_RUNS = 60;

export const list = () => shared("automations.list") ?? [];
export const state = () => shared("automations.state") ?? {};
export const runs = () => shared("automations.runs") ?? [];

export function setState(id, value) {
  const { [id]: _old, ...rest } = state();
  setShared("automations.state", value ? { ...rest, [id]: value } : rest);
}

// What keeps an automation from being saved, or null.
export function problem(a) {
  if (!a.name) return "Give it a name";
  if (a.kind === "agent" && !a.agent) return "Choose an agent";
  if (!a.text) return a.kind === "agent" ? "Write a prompt" : "Write a command";
  if (!a.folder) return "Choose a folder";
  if (!a.schedule) return "Say when it runs";
  if (valid(a.schedule)) return null;
  if (a.schedule.kind === "every") return "The interval is a whole number, up to 30 days";
  return a.schedule.days?.length ? "The time looks like 09:00" : "Choose at least one day";
}

export function save(automation) {
  const all = list();
  setShared("automations.list", all.some((a) => a.id === automation.id)
    ? all.map((a) => (a.id === automation.id ? automation : a)) : [...all, automation]);
  setState(automation.id, automation.enabled ? { next: nextRun(automation.schedule, Date.now()) } : null);
}

export function remove(id) {
  setShared("automations.list", list().filter((a) => a.id !== id));
  setState(id, null);
}

export function runNow(id) {
  setState(id, { ...state()[id], now: true });
}

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function addRun(run) {
  setShared("automations.runs", [run, ...runs()].slice(0, MAX_RUNS));
}

export function updateRun(id, change) {
  setShared("automations.runs", runs().map((r) => (r.id === id ? { ...r, ...change } : r)));
}

// The scheduler is a floating copy of this mod in the shown layout.
export const FLOAT = { id: "automations-scheduler", content: { mod: "automations", props: { part: "scheduler" } }, edge: "bottom", align: "end" };

export function schedulerOn(node = layout()) {
  if (!node || typeof node !== "object") return false;
  return (node.floating ?? []).some((f) => f.content?.mod === "automations")
    || (node.children ?? []).some((child) => schedulerOn(child));
}

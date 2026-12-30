// Turns what scan.ps1 / scan.sh print into sessions and messages.
// The agents' formats are their own and change: read leniently, never throw.

// A string field of a line that may have been cut in the middle. `last`: the last one.
function field(line, name, last = false) {
  const all = [...line.matchAll(new RegExp(`"${name}":"((?:[^"\\\\]|\\\\.)*)`, "g"))];
  const raw = (last ? all.at(-1) : all[0])?.[1];
  if (raw === undefined) return null;
  try { return JSON.parse(`"${raw}"`); } catch { return raw.replace(/\\u?[0-9a-fA-F]{0,3}$/, "").replace(/\\[nrt]/g, " ").replace(/\\(.)/g, "$1"); }
}

export const oneLine = (text) => (text ?? "").replace(/\s+/g, " ").trim();
const idOf = (path) => /([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/i.exec(path)?.[1] ?? null;

function describe(file, heads) {
  const { agent, path } = file, first = heads[0] ?? "";
  const session = { ...file, key: path, id: null, folder: null, title: null, prompt: null, auto: false, helper: false };
  const prompt = heads.find((l) => /"role":"user"/.test(l) && !/^\{"type":"(ai|custom)-title"/.test(l));
  if (prompt) session.prompt = oneLine(agent === "claude" ? field(prompt.slice(prompt.indexOf('"role":"user"')), "content") ?? field(prompt, "text") : field(prompt, "text") ?? field(prompt, "content")).slice(0, 300) || null;
  if (agent === "claude") {
    session.id = path.split(/[\\/]/).pop().replace(/\.jsonl$/, "");
    // Folder and origin come after the message in its line.
    const at = prompt ?? heads.find((l) => l.includes('"cwd":"')) ?? first;
    session.folder = field(at, "cwd", true);
    session.auto = (field(at, "entrypoint", true) ?? "").startsWith("sdk");
    const named = heads.findLast((l) => /^\{"type":"(ai|custom)-title"/.test(l));
    if (named) session.title = field(named, "customTitle") ?? field(named, "aiTitle");
  } else if (agent === "codex") {
    session.id = field(first, "id") ?? idOf(path);
    session.folder = field(first, "cwd");
    session.auto = field(first, "originator") === "codex_exec";
    session.helper = /"source":\{"subagent"/.test(first);
  } else {
    session.id = field(first, "id");
    session.folder = field(first, "cwd");
    const named = heads.findLast((l) => l.includes('"type":"session_info"'));
    if (named) session.title = field(named, "name", true);
  }
  return session;
}

/** The sessions after a scan, newest first. `before`: those of the last one, for files that did not change. */
export function sessionsFrom(output, before = []) {
  const known = new Map(before.map((s) => [s.key, s])), files = [], titles = new Map(), problems = [];
  let opencode = null;
  for (const row of output.split(/\r?\n/)) {
    const kind = row.slice(0, 2), text = row.slice(2);
    if (kind === "F\t") {
      const [agent, time, size, ...path] = text.split("\t");
      files.push({ file: { agent, time: Number(time), size: Number(size), path: path.join("\t") }, heads: [] });
    } else if (kind === "H\t") files.at(-1)?.heads.push(text);
    else if (kind === "I\t") { const id = field(text, "id"), name = field(text, "thread_name"); if (id && name) titles.set(id, name); }
    else if (kind === "O\t") try { opencode = JSON.parse(text); } catch { problems.push("opencode"); }
    else if (kind === "E\t") problems.push(text);
  }
  const sessions = files.map(({ file, heads }) => {
    const old = known.get(file.path);
    if (heads.length) return describe(file, heads);
    return old && { ...old, time: file.time, size: file.size };
  }).filter((s) => s?.id && s.folder && (s.title || s.prompt) && !s.helper);
  for (const s of sessions) if (s.agent === "codex" && titles.has(s.id)) s.title = titles.get(s.id);
  const rows = opencode ?? [];
  if (opencode) for (const r of rows) sessions.push({ agent: "opencode", key: `opencode:${r.id}`, id: r.id, folder: r.directory, title: r.title, prompt: null, time: r.time, auto: false, helper: false });
  else sessions.push(...before.filter((s) => s.agent === "opencode" && problems.length));
  return { sessions: sessions.sort((a, b) => b.time - a.time), problems };
}

const windowsPath = (p) => /^[a-z]:|^\\\\/i.test(p);
function comparable(path) {
  const p = path.replace(/\\/g, "/").replace(/\/+$/, "");
  return windowsPath(path) ? p.toLowerCase() : p;
}
/** Whether a session belongs to a space: started in its folder or below. */
export function inFolder(folder, root) {
  if (!folder || !root) return false;
  const a = comparable(folder), b = comparable(root);
  return a === b || a.startsWith(b + "/");
}

export function filterSessions(sessions, { root, query, auto }) {
  const words = oneLine(query).toLowerCase().split(" ").filter(Boolean);
  return sessions.filter((s) => (auto || !s.auto) && (root === undefined || inFolder(s.folder, root)) &&
    words.every((w) => `${s.title ?? ""} ${s.prompt ?? ""} ${s.folder ?? ""} ${s.agent}`.toLowerCase().includes(w)));
}

function textOf(content) {
  if (typeof content === "string") return content;
  return (Array.isArray(content) ? content : []).filter((c) => ["text", "input_text", "output_text"].includes(c?.type)).map((c) => c.text).join("\n");
}
// What the agents add to the person's words on their own.
const added = (text) => /^\s*(<[a-zA-Z][\w-]*[ >]|# AGENTS\.md)/.test(text);

/** The messages of one conversation: { role, text }, neighbours of one role joined. */
export function messagesFrom(output) {
  const all = []; let dropped = 0;
  const add = (role, text) => {
    text = (text ?? "").trim();
    if (!text || !["user", "assistant"].includes(role) || (role === "user" && added(text))) return;
    if (text.length > 20000) text = text.slice(0, 20000) + "\n…";
    const last = all.at(-1);
    if (last?.role === role && role === "assistant") last.text += `\n\n${text}`;
    else all.push({ role, text });
  };
  for (const row of output.split(/\r?\n/)) {
    const kind = row.slice(0, 2), text = row.slice(2);
    try {
      if (kind === "D\t") dropped = Number(text) || 0;
      else if (kind === "O\t") for (const r of JSON.parse(text)) add(r.role, r.text);
      else if (kind === "M\t") {
        const line = JSON.parse(text), message = line.message ?? line.payload;
        if (!line.isSidechain && message) add(message.role, textOf(message.content));
      }
    } catch { /* a line still being written */ }
  }
  return { messages: all.slice(-200), dropped: dropped + Math.max(0, all.length - 200) };
}

/** How to continue a session. `run`: how Herdr starts that agent. */
export function resumeArgv(session, run) {
  const args = { claude: ["--resume", session.id], codex: ["resume", session.id], opencode: ["--session", session.id], pi: ["--session", session.path] };
  return [...(run ?? [session.agent]), ...args[session.agent]];
}

export function ago(time, now) {
  const minutes = Math.floor((now - time) / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 43200) return `${Math.floor(minutes / 1440)}d`;
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

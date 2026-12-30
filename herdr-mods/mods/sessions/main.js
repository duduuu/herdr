// Sessions: past conversations with Claude Code, Codex, OpenCode and Pi on this computer,
// for the shown space or all of them. Reads the agents' own records and changes nothing in them.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, TextView } from "gpui-base";
import { appHome, checking, exec, home, knownAgents, layout, panes, props, run, spaces, theme, window } from "herdr";
import { ago, filterSessions, messagesFrom, oneLine, resumeArgv, sessionsFrom } from "./records.js";

const HERE = "mods/sessions", EVERY = 30000, PAGE = 100;
const AGENTS = {
  claude: { name: "Claude Code", icon: "icons/claude.svg" },
  codex: { name: "Codex", icon: "icons/codex.svg" },
  opencode: { name: "OpenCode", icon: "icons/opencode.svg", tint: true },
  pi: { name: "Pi", icon: "icons/pi.svg", tint: true },
};

async function script(windowsArgs, linuxArgs) {
  const folder = `${appHome()}/${HERE}`;
  const r = window()?.platform === "windows"
    ? await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", `${folder}/scan.ps1`, ...windowsArgs], { timeout: 60000 })
    : await exec("sh", [`${folder}/scan.sh`, ...linuxArgs], { timeout: 60000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "Could not read the session records");
  return r.stdout;
}

// Mods may only look at files in the home folder, but a program starts in any folder there is.
async function folderExists(cwd) {
  const [command, args] = window()?.platform === "windows" ? ["cmd.exe", ["/d", "/c", "exit 0"]] : ["true", []];
  return exec(command, args, { cwd }).then(() => true, () => false);
}

function findNode(node, id) {
  if (!node || node.id === id) return node ?? null;
  for (const child of node.children ?? []) { const found = findNode(child, id); if (found) return found; }
  return null;
}
// Hidden panels keep running: they should not keep reading files.
function onScreen() {
  if (window()?.active === false) return false;
  const root = layout(), panel = findNode(root, "panel"), body = findNode(root, "panel-body");
  return !panel || !body || (!panel.hidden && body.active === "sessions");
}

// Where a space is now: its first terminal's folder, as its name goes. The folder it was made in never changes.
const placeOf = (space) => panes().find((p) => p.terminal && p.cwd && space.tabs.some((x) => x.id === p.tab))?.cwd || space.folder;

export default class Sessions extends View {
  init(_props, cx) {
    this.sessions = []; this.scannedAt = 0; this.since = 0;
    this.tops = new Map(); // folder -> its repo's top, or itself outside one
    this.scope = "space"; this.auto = false; this.limit = PAGE; this.query = "";
    this.input = InputState.new({ placeholder: "Search sessions" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); this.limit = PAGE; cx.notify(); });
    if (checking()) return;
    cx.timer.every(1000, (cx) => { if (onScreen() && Date.now() - this.scannedAt > EVERY) this.scan(cx); });
  }

  // Herdr names a space after its repo, so a folder inside one stands for the whole repo.
  findTop(cwd, cx) {
    if (!cwd || this.asked === cwd || checking()) return;
    this.asked = cwd;
    cx.spawn(async (cx) => {
      const r = cwd === home() ? null : await exec("git", ["-C", cwd, "rev-parse", "--show-toplevel"], { timeout: 10000 }).catch(() => null);
      const top = (r?.code === 0 && r.stdout.trim()) || cwd;
      if (this.tops.get(cwd) === top) return;
      this.tops.set(cwd, top);
      cx.notify();
    });
  }

  scan(cx) {
    if (this.scanning) return;
    this.scanning = true;
    this.asked = null; // a folder can become a repo
    cx.notify();
    cx.spawn(async (cx) => {
      const started = Date.now();
      try {
        const { sessions, problems } = sessionsFrom(await script(["-Since", String(this.since)], ["list", String(this.since)]), this.sessions);
        this.sessions = sessions; this.problems = problems; this.error = null; this.loaded = true;
        this.since = started - 5000; // a file written while it was being read is read again
      } catch (e) { this.error = String(e?.message ?? e); }
      finally { this.scanning = false; this.scannedAt = Date.now(); cx.notify(); }
    });
  }

  show(session, cx) {
    this.open = session; this.talk = null; this.talkError = null; this.resumeError = null;
    cx.notify();
    if (!session) return;
    cx.spawn(async (cx) => {
      try {
        const out = session.agent === "opencode"
          ? await script(["-OpenCode", session.id], ["opencode", session.id])
          : await script(["-Agent", session.agent, "-Read", session.path], ["read", session.agent, session.path]);
        if (this.open === session) this.talk = messagesFrom(out);
      } catch (e) { if (this.open === session) this.talkError = String(e?.message ?? e); }
      cx.notify();
    });
  }

  resume(session, cx) {
    if (this.starting) return;
    this.starting = true; this.resumeError = null;
    cx.spawn(async (cx) => {
      try {
        const agent = (await knownAgents().catch(() => [])).find((a) => a.run[0] === session.agent);
        if (agent && !agent.installed) throw new Error(`${AGENTS[session.agent].name} is not installed`);
        // The agents look a session up by the folder it was started in.
        if (!session.folder || !(await folderExists(session.folder))) throw new Error(`Its folder is no longer there: ${session.folder ?? "unknown"}`);
        const space = spaces().find((s) => s.active);
        run("tab.new", { ...(space && !space.machine ? { space: space.id } : {}), folder: session.folder, argv: resumeArgv(session, agent?.run) });
      } catch (e) { this.resumeError = String(e?.message ?? e); }
      finally { this.starting = false; cx.notify(); }
    });
  }

  icon(session, t, size = 15) {
    const { icon, tint } = AGENTS[session.agent];
    return (tint ? svg(icon).text_color(t.foreground) : image(icon)).size(size).flex_none();
  }

  row(s, t, now) {
    const title = s.title || s.prompt || "Untitled session";
    return h_flex().id(`session-${s.key}`).px(8).py(6).gap(9).flex_none().items_start().rounded(7).cursor_pointer().hover((h) => h.bg(t.hover))
      .tooltip(oneLine(title).slice(0, 200)).on_click((_e, cx) => this.show(s, cx))
      .child(div().pt(2).flex_none().child(this.icon(s, t)))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().w_full().truncate().child(oneLine(title)))
        .child(div().w_full().truncate().text_size(11.5).text_color(t.dim).child(s.folder ?? "")))
      .child(div().flex_none().pt(1).text_size(11.5).text_color(t.dim).child(ago(s.time, now)));
  }

  listPage(t, cx) {
    const space = spaces().find((s) => s.active), here = this.scope === "space";
    const cwd = here && space && !space.machine ? placeOf(space) : undefined;
    this.findTop(cwd, cx);
    const root = this.tops.get(cwd) ?? cwd;
    const found = here && (!space || space.machine) ? [] : filterSessions(this.sessions, { root, query: this.query, auto: this.auto });
    const choice = (id, label) => div().id(`scope-${id}`).px(10).h(24).flex().items_center().rounded(6).cursor_pointer().text_size(12)
      .when(this.scope === id, (el) => el.bg(t.selected)).text_color(this.scope === id ? t.foreground : t.muted).hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { this.scope = id; this.limit = PAGE; cx.notify(); }).child(label);
    const empty = here && space?.machine ? "This space is on another machine. Only sessions on this computer are listed."
      : !this.loaded ? "Reading sessions…" : this.query ? "No matches" : here ? "No sessions in this space's folder" : "No sessions";
    const now = Date.now();
    return v_flex().flex_1().min_h(0)
      .child(v_flex().flex_none().px(10).pt(4).pb(8).gap(8)
        .child(h_flex().gap(4).items_center().child(choice("space", "Space")).child(choice("all", "All")).child(div().flex_1())
          .child(div().id("auto").px(8).h(24).flex().items_center().rounded(6).cursor_pointer().text_size(12)
            .when(this.auto, (el) => el.bg(t.selected)).text_color(this.auto ? t.foreground : t.dim).hover((s) => s.text_color(t.foreground))
            .tooltip("Also list runs started by scripts (claude -p, codex exec)")
            .on_click((_e, cx) => { this.auto = !this.auto; cx.notify(); }).child("Scripted")))
        .child(Input.new(this.input).h(30).px(9).rounded(7).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground)))
      .child(v_flex().id("session-list").flex_1().min_h(0).overflow_y_scrollbar().px(6).pb(6)
        .when(Boolean(this.error), (el) => el.child(div().p(8).text_size(12).text_color(t.ansi1).child(this.error)))
        .children(found.slice(0, this.limit).map((s) => this.row(s, t, now)))
        .when(!found.length && !this.error, (el) => el.child(div().p(8).text_size(12).text_color(t.dim).child(empty)))
        .when(found.length > this.limit, (el) => el.child(div().id("more").p(8).cursor_pointer().text_size(12).text_color(t.muted).hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => { this.limit += PAGE; cx.notify(); }).child(`Show more (${found.length - this.limit})`)))
        .when(Boolean(this.problems?.includes("opencode")), (el) => el.child(div().p(8).text_size(11).text_color(t.dim).child("OpenCode's sessions could not be read (its `opencode db` command is needed)."))));
  }

  talkPage(t) {
    const s = this.open;
    return v_flex().flex_1().min_h(0)
      .child(v_flex().flex_none().px(14).pt(4).pb(10).gap(6).border_b(1).border_color(t.border)
        .child(div().w_full().truncate().font_medium().child(oneLine(s.title || s.prompt || "Untitled session")))
        .child(h_flex().gap(6).items_center().text_size(11.5).text_color(t.dim).child(this.icon(s, t, 13))
          .child(div().flex_1().min_w(0).truncate().child(`${AGENTS[s.agent].name} · ${new Date(s.time).toLocaleString()} · ${s.folder ?? ""}`)))
        .when(Boolean(this.resumeError), (el) => el.child(div().text_size(12).text_color(t.ansi1).child(this.resumeError)))
        .child(h_flex().child(div().id("resume").h(28).px(12).flex().items_center().rounded(7).cursor_pointer().bg(t.solid).text_color(t.solid_foreground).text_size(12.5).font_medium()
          .tooltip("Continue it in a new tab").on_click((_e, cx) => this.resume(s, cx)).child("Resume"))))
      .child(v_flex().id("session-talk").flex_1().min_h(0).overflow_y_scrollbar().p(12).gap(12)
        .when(Boolean(this.talk?.dropped), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(`${this.talk.dropped} earlier or very large messages are not shown`)))
        .children((this.talk?.messages ?? []).map((m, i) => m.role === "user"
          ? div().id(`m${i}`).flex_none().px(10).py(8).rounded(8).bg(t.raised).child(m.text)
          : div().id(`m${i}`).flex_none().child(TextView.markdown(`t${i}`, m.text).selectable(true))))
        .when(!this.talk?.messages.length, (el) => el.child(div().text_size(12).text_color(this.talkError ? t.ansi1 : t.dim).child(this.talkError ?? (this.talk ? "No text in this session" : "Reading the conversation…")))));
  }

  render(cx) {
    const t = theme(), bare = props()?.bare === true;
    return v_flex().id("sessions").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center().when(bare, (el) => el.text_size(12.5))
        .when(Boolean(this.open), (el) => el.child(div().id("sessions-back").w(20).cursor_pointer().text_color(t.muted).accessibility_label("Back to the list").on_click((_e, cx) => this.show(null, cx)).child("←")))
        .child(div().font_medium().child("Sessions")).child(div().flex_1())
        .when(!this.open, (el) => el.child(div().id("sessions-refresh").cursor_pointer().text_size(12).text_color(t.dim).hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => this.scan(cx)).child(this.scanning ? "Reading…" : "Refresh"))))
      .child(this.open ? this.talkPage(t) : this.listPage(t, cx));
  }
}

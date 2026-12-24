// Automations: agents and commands that start on a schedule while Herdr is open.
// One copy floats in the layout as the scheduler, drawing only a chip while
// something runs; the same mod opened from the palette is the dialog.
import { View, div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, Textarea, TextareaState } from "gpui-base";
import { appHome, checking, closeOverlay, focused, knownAgents, layout, nextCommand, panes, pickFolder, props, run as command, shared, spaces, theme } from "herdr";
import { isActive, tick } from "./engine.js";
import { answer } from "./requests.js";
import { describe, when } from "./schedule.js";
import { FLOAT, list, newId, problem, remove, runNow, runs, save, schedulerOn, state } from "./store.js";

const SHIPPED = ["main", "terminals"];
const DAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]];
const STATUS = {
  starting: ["Starting", "working"], running: ["Running", "working"], working: ["Working", "working"], blocked: ["Needs you", "blocked"],
  done: ["Done", "done"], started: ["Started", "done"], failed: ["Failed", "ansi1"], skipped: ["Skipped", "muted"], missed: ["Missed", "muted"],
};

export default class Automations extends View {
  init(_props, cx) {
    this.scheduler = props()?.part === "scheduler";
    if (this.scheduler) {
      if (checking()) return;
      cx.timer.every(2000, (cx) => tick(cx));
      cx.spawn(async (cx) => {
        for (;;) {
          await answer(await nextCommand());
          cx.notify();
        }
      });
      return;
    }
    this.handle = cx.focus_handle();
    this.ask = InputState.new({ placeholder: "Every weekday at 9, summarize yesterday's commits" });
    this.ask.on("submit", (_e, cx) => this.askAgent(cx));
    this.ask.focus();
    this.agents = [];
    this.form = null;
    if (checking()) return;
    cx.timer.every(30000, (cx) => cx.notify()); // the times in the list
    cx.spawn(async (cx) => {
      this.agents = (await knownAgents().catch(() => [])).filter((a) => a.installed);
      this.helper = this.agents[0] ?? null;
      if (this.form && !this.form.agent) this.form.agent = this.agents[0] ?? null;
      cx.notify();
    });
  }

  render(cx) {
    if (this.scheduler) return this.chip();
    const t = theme();
    return v_flex().id("automations").track_focus(this.handle).size_full().min_h(0).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(this.form ? this.formPage(t) : this.listPage(t));
  }

  chip() {
    const t = theme(), active = runs().filter(isActive);
    if (!active.length) return div();
    const blocked = active.find((r) => r.status === "blocked");
    return h_flex().id("chip").h(24).px(10).gap(7).items_center().cursor_pointer().text_size(12).text_color(t.muted)
      .on_click(() => (blocked?.terminal ? command("pane.focus", { terminal: blocked.terminal }) : command("mod.open", { name: "automations" })))
      .child(div().size(7).rounded(4).bg(blocked ? t.blocked : t.working))
      .child(blocked ? `${blocked.name} needs you` : active.length === 1 ? active[0].name : `${active.length} automations running`);
  }

  action(id, label, onClick, { primary = false, danger = false } = {}) {
    const t = theme();
    return h_flex().id(id).h(28).px(11).flex_none().items_center().rounded(7).text_size(12).font_medium().cursor_pointer()
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : danger ? t.ansi1 : t.foreground).hover((s) => s.opacity(0.85))
      .on_click(onClick).child(label);
  }

  header(t, title, ...actions) {
    return h_flex().h(54).px(18).gap(8).flex_none().items_center().border_b(1).border_color(t.border)
      .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().child(title)).children(actions);
  }

  // ---- the list

  listPage(t) {
    const all = list(), past = runs();
    return v_flex().size_full().min_h(0)
      .child(this.header(t, "Automations",
        this.action("new", "Fill in a form", (_e, cx) => this.edit(null, cx)),
        this.action("close", "Close", () => closeOverlay(props().overlay))))
      .when(!schedulerOn(), (el) => el.child(this.schedulerOff(t)))
      .when(schedulerOn(), (el) => el.child(this.askBox(t)))
      .child(v_flex().id("list").flex_1().min_h(0).overflow_y_scrollbar().p(12).gap(6)
        .children(all.map((a) => this.row(a, t)))
        .when(!all.length, (el) => el.child(div().p(16).text_color(t.muted).child("Nothing scheduled yet. An automation starts an agent with a prompt, or runs a command, at the times you choose while Herdr is open.")))
        .when(past.length > 0, (el) => el
          .child(div().px(8).pt(14).pb(2).flex_none().text_size(11.5).text_color(t.dim).child("Latest runs"))
          .children(past.map((r) => this.pastRun(r, t)))));
  }

  // Automations are made and managed by talking to an agent, in a tab of its own.
  askBox(t) {
    return v_flex().px(18).py(14).gap(9).flex_none().border_b(1).border_color(t.border)
      .child(div().text_size(12.5).text_color(t.muted).child("Tell an agent what to automate, or what to change, pause or delete"))
      .child(h_flex().gap(8).items_center().child(this.input(this.ask).flex_1())
        .child(this.action("ask", "Ask", (_e, cx) => this.askAgent(cx), { primary: true })))
      .when(this.agents.length > 1, (el) => el.child(this.choices("helper", this.agents.map((a) => [a.key, a.name]), this.helper?.key,
        (k) => { this.helper = this.agents.find((a) => a.key === k); })))
      .when(Boolean(this.problem), (el) => el.child(div().text_size(12).text_color(t.ansi1).child(this.problem)));
  }

  askAgent(cx) {
    const text = this.ask.value().trim();
    this.problem = !text ? "Write what you want" : !this.helper ? "No installed agent was found" : null;
    if (this.problem) return cx.notify();
    command("tab.new", { name: "Automations", folder: this.here(), argv: this.helper.run,
      task: `${text}\n\n(This is about my Herdr automations. Use the herdr-automations skill, or follow ${appHome()}/mods/automations/SKILL.md)` });
    closeOverlay(props().overlay);
  }

  here() {
    const f = focused();
    return panes().find((p) => p.pane === f?.pane)?.cwd || f?.cwd || spaces().find((s) => s.active && !s.machine)?.folder || "";
  }

  schedulerOff(t) {
    const name = shared("layout") ?? layout()?.name ?? "main", shipped = SHIPPED.includes(name);
    return h_flex().mx(12).mt(12).p(12).gap(10).flex_none().items_center().rounded(8).bg(t.raised).border_1().border_color(t.blocked)
      .child(div().flex_1().min_w(0).text_size(12.5).child(shipped
        ? "The scheduler isn't in this layout, so nothing starts. Herdr's own layouts can't be changed: duplicate this one first."
        : "The scheduler isn't in this layout, so nothing starts."))
      .child(shipped
        ? this.action("clone", "Duplicate layout", () => command("layout.clone", { name }), { primary: true })
        : this.action("enable", "Turn on", (_e, cx) => { this.enable(); cx.notify(); }, { primary: true }));
  }

  enable() {
    const tree = layout();
    if (tree) command("layout.set", { layout: { ...tree, floating: [...(tree.floating ?? []), FLOAT] } });
  }

  toggle(id, on, onClick) {
    const t = theme();
    return h_flex().id(id).w(34).h(20).p(2).flex_none().rounded(10).items_center().cursor_pointer().bg(on ? t.solid : t.input)
      .when(on, (el) => el.justify_end()).on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); })
      .child(div().size(16).rounded(8).bg(on ? t.solid_foreground : t.popover));
  }

  row(a, t) {
    const now = Date.now(), next = state()[a.id]?.next;
    const what = a.kind === "agent" ? a.agent.name : "Command";
    return h_flex().id(`a-${a.id}`).px(12).py(10).gap(12).flex_none().items_center().rounded(8).border_1().border_color(t.border).cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.edit(a, cx))
      .child(this.toggle(`on-${a.id}`, a.enabled, (_e, cx) => { save({ ...a, enabled: !a.enabled }); cx.notify(); }))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().font_medium().text_color(a.enabled ? t.foreground : t.muted).child(a.name))
        .child(div().truncate().text_size(12).text_color(t.muted).child([describe(a.schedule), what, a.enabled && next ? `next ${when(next, now)}` : a.enabled ? "" : "off"].filter(Boolean).join(" · "))))
      .child(this.action(`now-${a.id}`, "Run now", (_e, cx) => { cx.stop_propagation(); runNow(a.id); cx.notify(); }));
  }

  pastRun(r, t) {
    const [label, color] = STATUS[r.status] ?? [r.status, "muted"], open = this.shown === r.id;
    const alive = r.terminal && panes().some((p) => p.terminal === r.terminal);
    return v_flex().flex_none()
      .child(h_flex().id(`r-${r.id}`).h(30).px(8).gap(10).items_center().rounded(7).hover((s) => s.bg(t.hover)).cursor_pointer()
        .on_click((_e, cx) => {
          if (alive) {
            closeOverlay(props().overlay);
            command("pane.focus", { terminal: r.terminal });
          } else {
            this.shown = open ? null : r.id;
            cx.notify();
          }
        })
        .child(div().size(7).rounded(4).flex_none().bg(t[color]))
        .child(div().w(70).flex_none().text_size(12).text_color(t.muted).child(label))
        .child(div().flex_1().min_w(0).truncate().child(r.name))
        .child(div().flex_none().text_size(12).text_color(t.dim).child([alive ? "open tab" : r.detail ? (open ? "hide" : "details") : "", r.manual ? "by hand" : "", when(r.at, Date.now())].filter(Boolean).join(" · "))))
      .when(open, (el) => el.child(div().ml(24).mb(6).p(10).rounded(7).bg(t.background).font_family("monospace").text_size(12).text_color(t.muted).child(r.detail || "No output")));
  }

  // ---- the form

  edit(a, cx) {
    const every = a?.schedule.kind === "every" ? a.schedule.minutes : 60, hours = every % 60 === 0;
    const input = (value, placeholder) => InputState.new({ value, placeholder });
    this.form = {
      id: a?.id ?? null, enabled: a?.enabled ?? true,
      kind: a?.kind ?? "agent", agent: a?.agent ?? this.agents[0] ?? null,
      session: a?.session ?? "new", catchUp: a?.catchUp ?? false,
      when: a?.schedule.kind ?? "at", unit: hours ? 60 : 1, days: a?.schedule.days ?? [1, 2, 3, 4, 5],
      name: input(a?.name ?? "", "Morning triage"),
      folder: input(a?.folder ?? this.here(), "Folder it works in"),
      args: input((a?.args ?? []).join(" "), "Optional, e.g. --model sonnet"),
      amount: input(String(hours ? every / 60 : every), "1"),
      time: input(a?.schedule.time ?? "09:00", "09:00"),
      text: TextareaState.new({ value: a?.text ?? "", rows: 5, placeholder: "What the agent should do, or the command to run" }),
    };
    this.problem = null;
    this.form.name.focus();
    cx.notify();
  }

  leave(cx) {
    for (const key of ["name", "folder", "args", "amount", "time", "text"]) this.form[key].release();
    this.form = null;
    this.problem = null;
    this.handle.focus();
    cx.notify();
  }

  submit(cx) {
    const f = this.form;
    const [hours, minutes] = f.time.value().trim().split(":");
    const schedule = f.when === "every" ? { kind: "every", minutes: Number(f.amount.value()) * f.unit }
      : { kind: "at", time: `${(hours ?? "").padStart(2, "0")}:${minutes ?? ""}`, days: f.days };
    const a = {
      id: f.id ?? newId(), enabled: f.enabled, kind: f.kind, name: f.name.value().trim(), folder: f.folder.value().trim(), text: f.text.value().trim(),
      agent: f.kind === "agent" && f.agent ? { key: f.agent.key, name: f.agent.name, run: f.agent.run } : null,
      args: f.kind === "agent" ? f.args.value().trim().split(/\s+/).filter(Boolean) : [], session: f.session, catchUp: f.catchUp, schedule,
    };
    this.problem = problem(a);
    if (this.problem) return cx.notify();
    save(a);
    if (!schedulerOn() && !SHIPPED.includes(shared("layout") ?? "main")) this.enable();
    this.leave(cx);
  }

  choices(id, items, value, pick) {
    const t = theme();
    return h_flex().gap(5).flex_wrap().children(items.map(([key, label]) => {
      const on = Array.isArray(value) ? value.includes(key) : value === key;
      return h_flex().id(`${id}-${key}`).h(28).px(11).items_center().rounded(7).text_size(12).cursor_pointer().border_1()
        .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_color(on ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover)).on_click((_e, cx) => { pick(key); cx.notify(); }).child(label);
    }));
  }

  field(label, control, hint) {
    const t = theme();
    return h_flex().gap(14).items_start().flex_none()
      .child(div().w(96).pt(6).flex_none().text_size(12.5).text_color(t.muted).child(label))
      .child(v_flex().flex_1().min_w(0).gap(5).child(control).when(Boolean(hint), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(hint))));
  }

  input(state) {
    const t = theme();
    return Input.new(state).h(32).px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13).text_color(t.foreground);
  }

  formPage(t) {
    const f = this.form, agent = f.kind === "agent";
    const known = f.agent && !this.agents.some((a) => a.key === f.agent.key) ? [f.agent, ...this.agents] : this.agents;
    return v_flex().size_full().min_h(0)
      .child(this.header(t, f.id ? "Edit automation" : "New automation"))
      .child(v_flex().id("form").flex_1().min_h(0).overflow_y_scrollbar().p(18).gap(14)
        .child(this.field("Name", this.input(f.name)))
        .child(this.field("Runs", this.choices("kind", [["agent", "An agent"], ["command", "A command"]], f.kind, (k) => { f.kind = k; })))
        .when(agent, (el) => el.child(this.field("Agent", known.length
          ? this.choices("agent", known.map((a) => [a.key, a.name]), f.agent?.key, (k) => { f.agent = known.find((a) => a.key === k); })
          : div().pt(6).text_color(t.dim).child("Looking for installed agents…"))))
        .child(this.field(agent ? "Prompt" : "Command",
          Textarea.new(f.text).h(112).p(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13).text_color(t.foreground),
          agent ? null : "Runs in PowerShell (sh on Linux) without a window, for up to 10 minutes."))
        .child(this.field("Folder", h_flex().gap(8).items_center().child(this.input(f.folder).flex_1())
          .child(this.action("pick", "Browse…", (_e, cx) => cx.spawn(async (cx) => {
            const folder = await pickFolder({ prompt: "Choose" }).catch(() => null);
            if (folder && this.form === f) f.folder.set_value(folder);
            cx.notify();
          })))))
        .child(this.field("When", v_flex().gap(8)
          .child(this.choices("when", [["at", "At a time"], ["every", "Every"]], f.when, (k) => { f.when = k; }))
          .when(f.when === "at", (el) => el.child(h_flex().gap(10).items_center().child(this.input(f.time).w(76))
            .child(this.choices("day", DAYS, f.days, (d) => { f.days = f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d]; }))))
          .when(f.when === "every", (el) => el.child(h_flex().gap(10).items_center().child(this.input(f.amount).w(76))
            .child(this.choices("unit", [[1, "minutes"], [60, "hours"]], f.unit, (u) => { f.unit = u; }))))))
        .child(this.field("If missed", this.choices("missed", [[false, "Skip it"], [true, "Run once later"]], f.catchUp, (v) => { f.catchUp = v; }),
          "When Herdr was closed or the computer asleep at the time."))
        .when(agent, (el) => el
          .child(this.field("Each run", this.choices("session", [["new", "New tab"], ["replace", "New tab, close the last"], ["same", "Same conversation"]], f.session, (k) => { f.session = k; })))
          .child(this.field("Arguments", this.input(f.args), "Added to the agent's command. Without permission flags it waits for you when it needs approval."))))
      .child(h_flex().px(18).py(12).gap(8).flex_none().items_center().border_t(1).border_color(t.border)
        .when(Boolean(f.id), (el) => el.child(this.action("delete", this.sure === f.id ? "Really delete?" : "Delete", (_e, cx) => {
          if (this.sure !== f.id) { this.sure = f.id; return cx.notify(); }
          remove(f.id);
          this.sure = null;
          this.leave(cx);
        }, { danger: true })))
        .child(div().flex_1().text_size(12).text_color(t.ansi1).child(this.problem ?? ""))
        .child(this.action("cancel", "Cancel", (_e, cx) => { this.sure = null; this.leave(cx); }))
        .child(this.action("save", "Save", (_e, cx) => this.submit(cx), { primary: true })));
  }
}

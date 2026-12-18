// Herdr Pets (Windows) In-App Settings Dialog — native Herdr Settings style.
// Syncs live 2-way with HerdrPets.exe via mods/herdr-pets/settings.json.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  agents,
  checking,
  closeOverlay,
  exec,
  notify,
  props,
  run,
  theme,
} from "herdr";
import {
  CHARACTERS,
  DEDICATED_CHARACTERS,
  GENERIC_CHARACTERS,
  DEFAULT_PET_SETTINGS,
  allowedCharactersForAgent,
  getSharedPetSettings,
  loadPetSettings,
  petIconPath,
  resolvePetKey,
  savePetSettings,
  startPetSettingsWatch,
} from "./pet-sync.js";

const TABS = [
  { id: "general", title: "General" },
  { id: "agents", title: "Agents" },
  { id: "characters", title: "Characters" },
];

const SIZES = [
  { px: 38, label: "Small" },
  { px: 48, label: "Compact" },
  { px: 56, label: "Medium" },
  { px: 68, label: "Large" },
  { px: 80, label: "XL" },
];

const MOTIONS = [
  { val: "TaskbarWalk", label: "Taskbar Walk" },
  { val: "FreeRoam", label: "Free Roam" },
  { val: "Calm", label: "Calm" },
];

const LABELS = [
  { val: "OnHover", label: "On Hover" },
  { val: "Always", label: "Always" },
  { val: "Never", label: "Never" },
];

const MONITORS = [
  { val: "Primary", label: "Primary" },
  { val: "All", label: "All Monitors" },
  { val: "Display 1", label: "Display 1" },
  { val: "Display 2", label: "Display 2" },
];

function statusInfo(status, t) {
  switch (status) {
    case "blocked": return { label: "Needs you (!)", color: t.blocked };
    case "working": return { label: "Working", color: t.working };
    case "done": return { label: "Done", color: t.done };
    default: return { label: "Idle", color: t.idle ?? t.muted };
  }
}

export default class HerdrPetsSettings extends View {
  init(_props, cx) {
    const p = props();
    this.tab = p?.tab ?? (p?.agent ? "agents" : "general");
    this.selectedAgent = p?.agent ?? null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.running = null;
    this.busy = false;
    this.notice = "";
    this.cfg = getSharedPetSettings();
    this.stopWatch = null;

    if (checking()) return;
    this.stopWatch = startPetSettingsWatch(cx, (cx) => {
      this.cfg = getSharedPetSettings();
      cx.notify();
    });
    this.refreshProcess(cx);
  }

  async close() {
    if (this.stopWatch) this.stopWatch();
  }

  refreshProcess(cx) {
    cx.spawn(async (cx) => {
      try {
        const res = await exec("powershell.exe", [
          "-NoProfile",
          "-Command",
          "if (Get-Process -Name HerdrPets -ErrorAction SilentlyContinue) { 'RUNNING' } else { 'STOPPED' }",
        ]);
        this.running = res.stdout.trim() === "RUNNING";
      } catch {
        this.running = false;
      }
      cx.notify();
    });
  }

  updateCfg(patch, cx) {
    const next = { ...DEFAULT_PET_SETTINGS, ...this.cfg, ...patch };
    this.cfg = next;
    cx.notify();
    cx.spawn(async (cx) => {
      await savePetSettings(next);
      cx.notify();
    });
  }

  setAgentPet(address, enumName, cx) {
    const nextMap = { ...(this.cfg.PerAgentCharacter ?? {}) };
    if (!enumName) {
      for (const k of Object.keys(nextMap)) {
        if (k.toLowerCase() === address.toLowerCase()) delete nextMap[k];
      }
    } else {
      nextMap[address] = enumName;
    }
    this.updateCfg({ PerAgentCharacter: nextMap }, cx);
  }

  launchPets(cx, demo) {
    if (this.busy) return;
    this.busy = true;
    this.notice = demo ? "Starting demo pets..." : "Starting Herdr Pets...";
    cx.notify();
    const argList = demo ? "-ArgumentList '--demo'" : "";
    const ps = `
      $candidates = @(
        "$env:LOCALAPPDATA\\Programs\\herdr-pets\\HerdrPets.exe",
        "$env:USERPROFILE\\code\\herdrdev\\herdr-pets-win\\dist\\HerdrPets.exe"
      )
      $exe = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
      if (-not $exe) { Write-Error "HerdrPets.exe not found."; exit 1 }
      Get-Process -Name HerdrPets -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
      Start-Sleep -Milliseconds 150
      Start-Process -FilePath $exe ${argList}
    `;
    cx.spawn(async (cx) => {
      try {
        const res = await exec("powershell.exe", ["-NoProfile", "-Command", ps]);
        if (res.code === 0) {
          this.running = true;
          this.notice = demo ? "Desktop pets running in Demo Mode." : "Desktop pets running.";
        } else {
          this.notice = (res.stderr || "Failed to launch HerdrPets.exe").trim();
        }
      } catch (err) {
        this.notice = String(err);
      }
      this.busy = false;
      cx.notify();
    });
  }

  stopPets(cx) {
    if (this.busy) return;
    this.busy = true;
    this.notice = "Stopping desktop pets...";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await exec("powershell.exe", [
          "-NoProfile",
          "-Command",
          "Get-Process -Name HerdrPets -ErrorAction SilentlyContinue | Stop-Process -Force",
        ]);
        this.running = false;
        this.notice = "Desktop pets stopped.";
      } catch (err) {
        this.notice = String(err);
      }
      this.busy = false;
      cx.notify();
    });
  }

  pillGroup(t, idPrefix, items, activeVal, onPick) {
    return h_flex().gap(5).flex_wrap().children(
      items.map((it) => {
        const active = String(activeVal).toLowerCase() === String(it.val).toLowerCase();
        return div()
          .id(`${idPrefix}-${it.val}`)
          .px(10)
          .py(5)
          .rounded(6)
          .text_size(12)
          .cursor_pointer()
          .bg(active ? t.solid : t.raised)
          .text_color(active ? t.solid_foreground : t.foreground)
          .when(active, el => el.font_semibold())
          .when(!active, el => el.border(1).border_color(t.border).hover(s => s.bg(t.hover)))
          .on_click((_e, cx) => onPick(it.val, cx))
          .child(it.label);
      })
    );
  }

  settingRow(t, title, desc, control) {
    return h_flex()
      .items_center()
      .justify_between()
      .gap(16)
      .py(10)
      .border_b(1)
      .border_color(t.border)
      .child(
        v_flex().gap(2).flex_1().min_w(0)
          .child(div().text_size(13).font_medium().text_color(t.foreground).child(title))
          .when(Boolean(desc), el => el.child(div().text_size(11.5).text_color(t.muted).child(desc)))
      )
      .child(control);
  }

  togglePill(t, id, checked, onToggle) {
    return h_flex()
      .id(id)
      .w(42)
      .h(22)
      .p(2)
      .rounded(11)
      .items_center()
      .cursor_pointer()
      .bg(checked ? t.solid : t.raised)
      .border(1)
      .border_color(checked ? t.solid : t.input)
      .when(checked, el => el.justify_end())
      .when(!checked, el => el.justify_start())
      .on_click((_e, cx) => onToggle(!checked, cx))
      .child(div().size(16).rounded(8).bg(checked ? t.solid_foreground : t.muted));
  }

  renderGeneral(t) {
    const c = this.cfg;
    const statusDot = this.running ? t.done : t.muted;
    const statusLabel = this.running === null ? "Checking..." : this.running ? "Running" : "Stopped";

    return v_flex().gap(4)
      .child(
        h_flex().p(12).mb(8).rounded(8).bg(t.surface).border(1).border_color(t.border).items_center().justify_between().gap(10)
          .child(
            h_flex().items_center().gap(10)
              .child(image(petIconPath("claude")).size(32).flex_none())
              .child(
                v_flex().gap(2)
                  .child(
                    h_flex().items_center().gap(6)
                      .child(div().text_size(13.5).font_semibold().text_color(t.foreground).child("Desktop Overlay"))
                      .child(div().size(7).rounded(4).bg(statusDot))
                      .child(div().text_size(11.5).text_color(statusDot).child(statusLabel))
                  )
                  .child(div().text_size(11.5).text_color(t.muted).child(this.notice || "Live 2-way sync with HerdrPets.exe"))
              )
          )
          .child(
            h_flex().gap(6)
              .child(
                div().id("pets-start").px(10).py(6).rounded(6).cursor_pointer().text_size(12).font_semibold()
                  .bg(t.solid).text_color(t.solid_foreground).hover(s => s.bg(t.accent))
                  .on_click((_e, cx) => this.launchPets(cx, false))
                  .child(this.running ? "Restart" : "Start")
              )
              .child(
                div().id("pets-demo").px(10).py(6).rounded(6).cursor_pointer().text_size(12)
                  .bg(t.raised).border(1).border_color(t.border).text_color(t.foreground).hover(s => s.bg(t.hover))
                  .on_click((_e, cx) => this.launchPets(cx, true))
                  .child("Demo")
              )
              .child(
                div().id("pets-stop").px(10).py(6).rounded(6).cursor_pointer().text_size(12)
                  .bg(t.raised).border(1).border_color(t.border).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
                  .on_click((_e, cx) => this.stopPets(cx))
                  .child("Stop")
              )
          )
      )
      .child(this.settingRow(t, "Show pets", "Toggle desktop overlay visibility without quitting.",
        this.togglePill(t, "tog-enabled", c.Enabled !== false, (v, cx) => this.updateCfg({ Enabled: v }, cx))))
      .child(this.settingRow(t, "Pet size", "Height of characters on your desktop.",
        this.pillGroup(t, "sz", SIZES.map(s => ({ val: s.px, label: s.label })), c.PetSizePx, (v, cx) => this.updateCfg({ PetSizePx: Number(v) }, cx))))
      .child(this.settingRow(t, "Motion style", "Where pets walk while agents work.",
        this.pillGroup(t, "mot", MOTIONS, c.Motion, (v, cx) => this.updateCfg({ Motion: v }, cx))))
      .child(this.settingRow(t, "Name labels", "When to show agent names above pets.",
        this.pillGroup(t, "lbl", LABELS, c.Labels, (v, cx) => this.updateCfg({ Labels: v }, cx))))
      .child(this.settingRow(t, "Monitor", "Which display hosts the desktop pets.",
        this.pillGroup(t, "mon", MONITORS, c.Monitor, (v, cx) => this.updateCfg({ Monitor: v }, cx))))
      .child(this.settingRow(t, "Chase mouse when blocked", "Run toward your cursor with '!' when an agent needs input.",
        this.togglePill(t, "tog-chase", Boolean(c.ChaseCursorWhenBlocked), (v, cx) => this.updateCfg({ ChaseCursorWhenBlocked: v }, cx))))
      .child(this.settingRow(t, "Click pet to focus agent", "Left-clicking a desktop pet jumps to that agent in Herdr.",
        this.togglePill(t, "tog-focus", Boolean(c.ClickToFocus), (v, cx) => this.updateCfg({ ClickToFocus: v }, cx))))
      .child(this.settingRow(t, "Show idle agents", "Keep resting (z) pets visible when agents are idle.",
        this.togglePill(t, "tog-idle", Boolean(c.ShowIdleAgents), (v, cx) => this.updateCfg({ ShowIdleAgents: v }, cx))))
      .child(this.settingRow(t, "Demo mode", "Include sample Claude / Codex / Pi / Antigravity pets.",
        this.togglePill(t, "tog-demo", Boolean(c.DemoMode), (v, cx) => this.updateCfg({ DemoMode: v }, cx))))
      .child(this.settingRow(t, "Launch with Windows", "Start desktop pets automatically on sign-in.",
        this.togglePill(t, "tog-win", Boolean(c.StartWithWindows), (v, cx) => this.updateCfg({ StartWithWindows: v }, cx))));
  }

  renderAgents(t) {
    const list = agents();
    if (list.length === 0) {
      return div().p(16).rounded(8).bg(t.surface).border(1).border_color(t.border).text_color(t.muted)
        .child("No active agents right now. Start Claude Code, Codex, Pi, or Antigravity to assign per-session pets!");
    }

    const overrides = this.cfg.PerAgentCharacter ?? {};
    return v_flex().gap(10).children(
      list.map((agent) => {
        const currentKey = resolvePetKey(agent.address, agent.app, agent.program?.key, agent.title, this.cfg);
        const currentMeta = CHARACTERS.find(c => c.key === currentKey) ?? CHARACTERS[0];
        const hasCustom = Object.keys(overrides).some(k => k.toLowerCase() === agent.address.toLowerCase());
        const expanded = this.selectedAgent === agent.address;
        const st = statusInfo(agent.status, t);
        const title = agent.pane_name || agent.program?.name || agent.app || agent.address;

        return v_flex().rounded(8).bg(t.surface).border(1).border_color(expanded ? t.accent : t.border).p(10).gap(8)
          .child(
            h_flex().items_center().justify_between().gap(10)
              .child(
                h_flex().id(`ag-head-${agent.address}`).flex_1().min_w(0).items_center().gap(10).cursor_pointer()
                  .on_click((_e, cx) => {
                    this.selectedAgent = expanded ? null : agent.address;
                    cx.notify();
                  })
                  .child(image(petIconPath(currentKey)).size(28).flex_none())
                  .child(
                    v_flex().gap(1).flex_1().min_w(0)
                      .child(
                        h_flex().gap(6).items_center()
                          .child(div().font_semibold().truncate().text_color(t.foreground).child(`${title} (${agent.address})`))
                          .child(div().px(6).py(1).rounded(4).bg(t.raised).text_size(10.5).text_color(st.color).child(st.label))
                      )
                      .child(div().text_size(11.5).text_color(t.muted).child(`${currentMeta.name}${hasCustom ? " · Custom" : " · Auto"} · ${agent.space_name}`))
                  )
              )
              .child(
                h_flex().gap(6)
                  .when(hasCustom, el => el.child(
                    div().id(`ag-rst-${agent.address}`).px(8).py(4).rounded(5).cursor_pointer().text_size(11.5)
                      .bg(t.raised).border(1).border_color(t.border).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
                      .on_click((_e, cx) => this.setAgentPet(agent.address, null, cx))
                      .child("Auto")
                  ))
                  .child(
                    div().id(`ag-pick-${agent.address}`).px(8).py(4).rounded(5).cursor_pointer().text_size(11.5)
                      .bg(expanded ? t.solid : t.raised)
                      .text_color(expanded ? t.solid_foreground : t.foreground)
                      .when(!expanded, el => el.border(1).border_color(t.border).hover(s => s.bg(t.hover)))
                      .on_click((_e, cx) => {
                        this.selectedAgent = expanded ? null : agent.address;
                        cx.notify();
                      })
                      .child(expanded ? "Hide" : "Change Pet")
                  )
                  .child(
                    div().id(`ag-go-${agent.address}`).px(8).py(4).rounded(5).cursor_pointer().text_size(11.5)
                      .bg(t.raised).border(1).border_color(t.border).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
                      .on_click(() => { closeOverlay(props().overlay); run("agent.focus", { terminal: agent.address }); })
                      .child("Focus")
                  )
              )
          )
          .when(expanded, el => el.child(
            h_flex().gap(6).flex_wrap().pt(6).border_t(1).border_color(t.border).children(
              allowedCharactersForAgent(agent.app, agent.program?.key, agent.title).map((ch) => {
                const chosen = ch.key === currentKey;
                return h_flex()
                  .id(`pick-${agent.address}-${ch.key}`)
                  .px(8)
                  .py(5)
                  .gap(6)
                  .rounded(6)
                  .items_center()
                  .cursor_pointer()
                  .bg(chosen ? t.selected : t.raised)
                  .border(1)
                  .border_color(chosen ? t.accent : t.border)
                  .hover(s => s.bg(t.hover))
                  .on_click((_e, cx) => this.setAgentPet(agent.address, ch.enumName, cx))
                  .child(image(petIconPath(ch.key)).size(18).flex_none())
                  .child(div().text_size(11.5).text_color(chosen ? t.foreground : t.muted).child(ch.name));
              })
            )
          ));
      })
    );
  }

  renderCharacters(t) {
    const curMode = (this.cfg.Character ?? "Auto").toLowerCase();
    const pickMode = (val, cx) => {
      this.updateCfg({ Character: val, PerAgentCharacter: {} }, cx);
    };

    return v_flex().w_full().min_w(0).gap(12)
      .child(
        h_flex().w_full().min_w(0).gap(8).children([
          { val: "Auto", title: "Auto (Default)", desc: "Dedicated pets for Claude, Codex, Pi, Antigravity" },
          { val: "AllRandom", title: "Random Generic", desc: "Assign one of the 5 generic pets to each session" },
        ].map(m => {
          const active = curMode === m.val.toLowerCase();
          return v_flex().id(`mode-${m.val}`).flex_1().min_w(0).p(10).gap(3).rounded(8).cursor_pointer()
            .bg(active ? t.selected : t.surface)
            .border(1).border_color(active ? t.accent : t.border)
            .hover(s => s.bg(t.hover))
            .on_click((_e, cx) => pickMode(m.val, cx))
            .child(div().text_size(12.5).font_semibold().truncate().text_color(t.foreground).child(m.title))
            .child(div().text_size(11).line_height("15px").text_color(t.muted).child(m.desc));
        }))
      )
      .child(div().text_size(11.5).font_semibold().text_color(t.dim).child("AGENT-EXCLUSIVE (AUTO MODE ONLY)"))
      .child(
        h_flex().w_full().gap(8).flex_wrap().children(
          DEDICATED_CHARACTERS.map((ch) => {
            const active = curMode === "auto";
            return v_flex()
              .id(`excl-${ch.key}`)
              .w(122)
              .p(10)
              .gap(6)
              .rounded(8)
              .items_center()
              .cursor_pointer()
              .bg(active ? t.selected : t.surface)
              .border(1)
              .border_color(active ? t.accent : t.border)
              .hover(s => s.bg(t.hover))
              .tooltip(`Exclusive to ${ch.name} agents`)
              .on_click((_e, cx) => pickMode("Auto", cx))
              .child(image(petIconPath(ch.key)).size(36))
              .child(div().text_size(12).truncate().max_w(108).text_color(active ? t.foreground : t.muted).child(ch.name));
          })
        )
      )
      .child(div().text_size(11.5).font_semibold().text_color(t.dim).child("GENERIC CHARACTERS (PIN FOR ALL AGENTS)"))
      .child(
        h_flex().w_full().gap(8).flex_wrap().children(
          GENERIC_CHARACTERS.map((ch) => {
            const active = curMode === ch.key || curMode === ch.enumName.toLowerCase();
            return v_flex()
              .id(`gal-${ch.key}`)
              .w(122)
              .p(10)
              .gap(6)
              .rounded(8)
              .items_center()
              .cursor_pointer()
              .bg(active ? t.selected : t.surface)
              .border(1)
              .border_color(active ? t.accent : t.border)
              .hover(s => s.bg(t.hover))
              .on_click((_e, cx) => pickMode(ch.enumName, cx))
              .child(image(petIconPath(ch.key)).size(36))
              .child(div().text_size(12).truncate().max_w(108).text_color(active ? t.foreground : t.muted).child(ch.name));
          })
        )
      );
  }

  render(cx) {
    const t = theme();
    const count = agents().length;

    return h_flex()
      .id("herdr-pets-settings")
      .track_focus(this.handle)
      .on_key_down((e) => {
        if (e.key === "escape") closeOverlay(props().overlay);
      })
      .size_full()
      .bg(t.popover)
      .text_size(13)
      .child(
        v_flex()
          .w(176)
          .flex_none()
          .h_full()
          .bg(t.chrome)
          .border_r(1)
          .border_color(t.border)
          .p(12)
          .gap(4)
          .child(
            h_flex().items_center().gap(8).px(6).py(6).mb(6)
              .child(image(petIconPath("claude")).size(20))
              .child(div().text_size(14).font_semibold().text_color(t.foreground).child("Herdr Pets"))
          )
          .children(
            TABS.map((item) => {
              const active = this.tab === item.id;
              const badge = item.id === "agents" && count > 0 ? String(count) : null;
              return h_flex()
                .id(`pets-tab-${item.id}`)
                .h(32)
                .px(10)
                .rounded(7)
                .items_center()
                .justify_between()
                .cursor_pointer()
                .when(active, el => el.bg(t.selected))
                .text_color(active ? t.foreground : t.muted)
                .when(active, el => el.font_medium())
                .hover(s => s.bg(active ? t.selected : t.hover).text_color(t.foreground))
                .on_click((_e, cx) => { this.tab = item.id; cx.notify(); })
                .child(item.title)
                .when(Boolean(badge), el => el.child(div().text_size(11).text_color(t.dim).child(badge)));
            })
          )
          .child(div().flex_1())
          .child(
            div().px(8).py(6).text_size(11).text_color(t.dim)
              .child("Right-click any agent in the sidebar to change its pet.")
          )
      )
      .child(
        v_flex().flex_1().min_w(0).h_full()
          .child(
            h_flex().h(46).flex_none().px(18).items_center().justify_between().border_b(1).border_color(t.border)
              .child(div().text_size(14.5).font_semibold().text_color(t.foreground).child(
                this.tab === "general" ? "General" : this.tab === "agents" ? "Active Agents" : "Characters (9)"
              ))
              .child(
                div().id("pets-close").px(8).py(4).rounded(6).cursor_pointer().text_size(12).text_color(t.muted)
                  .hover(s => s.bg(t.hover).text_color(t.foreground))
                  .on_click(() => closeOverlay(props().overlay))
                  .child("Esc")
              )
          )
          .child(
            v_flex().id("pets-scroll").flex_1().w_full().min_w(0).min_h(0).p(18).overflow_y_scrollbar()
              .child(
                this.tab === "general"
                  ? this.renderGeneral(t)
                  : this.tab === "agents"
                    ? this.renderAgents(t)
                    : this.renderCharacters(t)
              )
          )
      );
  }
}

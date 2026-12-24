// Shows an HTML file as a browser draws it: render.ps1 has the installed Edge
// or Chrome draw the page, and this view shows the picture. It is a picture:
// "Browser" opens the real page. Elsewhere than on Windows it shows the text.
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex, InputState, TextView } from "gpui-base";
import { appHome, checking, exec, pickFiles, props, readTextFile, settings, theme, window } from "herdr";
import { asked, baseName, button, currentFolder, filePage, findFiles, message, nativeWindows, openInBrowser } from "./viewer.js";

const MOD = "html-viewer", KINDS = ["html", "htm"];

export default class HtmlViewer extends View {
  init(_props, cx) {
    this.filter = InputState.new({ placeholder: "Filter files" });
    this.filter.on("change", (_e, cx) => cx.notify());
    if (checking()) return;
    const p = props() ?? {};
    const ask = asked(MOD, p.view);
    this.stamp = ask?.stamp;
    const file = ask?.file ?? p.file;
    if (file) this.open(file, cx);
    else this.list(cx);
    cx.timer.every(1500, (cx) => {
      if (!this.file || window()?.visible === false) return;
      this.read(cx);
      this.drawIfNeeded(cx);
    });
  }

  list(cx) {
    this.file = null;
    this.files = null;
    this.error = null;
    const root = this.root = currentFolder() ?? this.root;
    cx.notify();
    if (!root) return;
    cx.spawn(async (cx) => {
      try { this.files = await findFiles(root, KINDS); }
      catch (e) { this.files = []; this.error = String(e?.message ?? e); }
      cx.notify();
    });
  }

  open(file, cx) {
    this.file = file;
    this.text = undefined;
    this.version = 0;
    this.page = null;
    this.drawn = null;
    this.error = null;
    this.read(cx);
    cx.notify();
  }

  read(cx) {
    if (this.reading === this.file) return;
    const file = this.reading = this.file;
    cx.spawn(async (cx) => {
      let text = null, missing = false;
      try { text = await readTextFile(file); missing = text === null; }
      catch { /* too large to read here; the browser can still draw it */ }
      if (this.reading === file) this.reading = null;
      if (this.file !== file || (this.version && this.text === text && this.missing === missing)) return;
      this.text = text;
      this.missing = missing;
      this.version++;
      this.drawIfNeeded(cx);
      cx.notify();
    });
  }

  // A pane changes width several times while it opens or is dragged: only the
  // width it ends up with is drawn. A few pixels are not worth a new picture.
  resized(width, cx) {
    this.width = width;
    cx.timer.after(150, (cx) => {
      if (this.width !== width) return;
      const next = Math.max(320, Math.round(width));
      if (!this.drawWidth || Math.abs(next - this.drawWidth) > 8) this.drawWidth = next;
      this.drawIfNeeded(cx);
    });
  }

  // One browser at a time; whatever changed meanwhile is drawn right after.
  drawIfNeeded(cx) {
    const width = this.drawWidth;
    if (this.drawing || !this.version || this.missing || !width || !nativeWindows()) return;
    const want = JSON.stringify([this.file, this.version, width]);
    if (this.drawn === want) return;
    this.drawing = true;
    this.drawn = want;
    const file = this.file;
    const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    cx.spawn(async (cx) => {
      let page = null, error = null;
      try {
        const r = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
          "-File", `${appHome()}/mods/${MOD}/render.ps1`, "-Page", file, "-OutDir", `${appHome()}/data/${MOD}`,
          "-Stamp", stamp, "-Width", String(width), "-Scale", "1.5"], { timeout: 70000 });
        if (r.code === 0) page = JSON.parse(r.stdout);
        else error = r.stderr.trim() || "The page could not be drawn";
      } catch (e) { error = String(e?.message ?? e); }
      this.drawing = false;
      if (this.file === file) {
        this.error = error;
        if (page) this.page = page;
      }
      this.drawIfNeeded(cx);
      cx.notify();
    });
    cx.notify();
  }

  browse(cx) {
    cx.spawn(async (cx) => {
      const files = await pickFiles({ prompt: "Open" }).catch(() => null);
      if (files?.[0] && /\.html?$/i.test(files[0])) this.open(files[0], cx);
    });
  }

  toolbar(t) {
    return h_flex().min_h(36).px(8).gap(4).flex_none().items_center().border_b(1).border_color(t.border)
      .child(button("back", "←", (_e, cx) => this.list(cx), { tip: "All files" }))
      .child(div().id("name").flex_1().min_w(0).truncate().text_size(12.5).font_medium().tooltip(this.file).child(this.page?.title || baseName(this.file)))
      .when(Boolean(this.drawing), (el) => el.child(div().px(4).flex_none().text_size(12).text_color(t.dim).child("Drawing…")))
      .child(button("browser", "Browser", () => openInBrowser(this.file), { tip: "Open in the default browser" }));
  }

  body(t) {
    if (this.missing) return message("This file is no longer there");
    const area = v_flex().id("page").flex_1().min_h(0).w_full().overflow_y_scrollbar();
    if (!nativeWindows()) return area.p(20).child(TextView.html("text", this.text ?? "").selectable(true));
    if (this.error) return message(this.error);
    if (!this.page) return message("Drawing the page…");
    const { width, strips, cut } = this.page;
    const scale = Math.min(1, (this.width ?? width) / width);
    return area.items_center()
      .children(strips.map((s) => image(`data/${MOD}/${s.name}`).w(width * scale).h(s.height * scale).flex_none()))
      .when(cut, (el) => el.child(message("The rest is cut off. Open it in the browser to see all of it.")));
  }

  render(cx) {
    const t = theme(), ask = asked(MOD, props()?.view);
    if (ask && ask.stamp !== this.stamp) {
      this.stamp = ask.stamp;
      this.open(ask.file, cx);
    }
    const root = v_flex().id("html-viewer").size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground)
      .on_size_change((size, cx) => {
        this.resized(size.width / (settings()?.zoom || 1), cx);
        cx.notify();
      });
    if (!this.file) {
      return root.child(filePage({ input: this.filter, root: this.root, files: this.files, error: this.error,
        onOpen: (file, cx) => this.open(file, cx), onBrowse: (_e, cx) => this.browse(cx) }));
    }
    return root.child(this.toolbar(t)).child(this.body(t));
  }
}

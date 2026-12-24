// Shows a Markdown file and follows it as it changes. Opened from the command
// palette, or by Ctrl-clicking a .md path in a terminal (link.js).
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState, InputState, ScrollHandle, TextView } from "gpui-base";
import { appHome, checking, pickFiles, props, readTextFile, settings, theme, window } from "herdr";
import { parse } from "./markdown.js";
import { asked, baseName, button, currentFolder, filePage, findFiles, message, nativeWindows, openInBrowser, parentOf, powershell, psQuote, resolvePath, reveal } from "./viewer.js";

const MOD = "md-viewer", KINDS = ["md", "markdown", "mdx"];
const PICTURES = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;

export default class MarkdownViewer extends View {
  init(_props, cx) {
    this.back = [];
    this.images = new Map();
    this.mode = "preview";
    this.outline = false;
    this.scroll = ScrollHandle.new();
    this.filter = InputState.new({ placeholder: "Filter files" });
    this.filter.on("change", (_e, cx) => cx.notify());
    if (checking()) return;
    const p = props() ?? {};
    const ask = asked(MOD, p.view);
    this.stamp = ask?.stamp;
    const file = ask?.file ?? p.file;
    if (file) this.open(file, cx);
    else this.list(cx);
    cx.timer.every(1500, (cx) => { if (this.file && window()?.visible !== false) this.read(cx); });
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

  open(file, cx, anchor = null) {
    if (this.file && this.file !== file) this.back.push(this.file);
    this.file = file;
    this.text = undefined;
    this.doc = null;
    this.error = null;
    this.images = new Map();
    this.anchor = anchor;
    this.scroll.release();
    this.scroll = ScrollHandle.new();
    this.setSource(null);
    this.read(cx);
    cx.notify();
  }

  read(cx) {
    if (this.reading === this.file) return;
    const file = this.reading = this.file;
    cx.spawn(async (cx) => {
      let text = null, error = null;
      try {
        text = await readTextFile(file);
        if (text === null) error = "This file is no longer there";
      } catch { error = "Cannot show this file (over 1 MiB, not UTF-8, or unreadable)"; }
      if (this.reading === file) this.reading = null;
      if (this.file !== file || (this.text === text && this.error === error)) return;
      this.error = error;
      this.text = text;
      this.doc = text === null ? null : parse(text);
      if (this.mode === "source") this.setSource(text);
      cx.notify();
      if (!this.doc) return;
      if (this.anchor) this.jump(this.anchor, cx);
      this.anchor = null;
      await this.loadImages(file, this.doc);
      cx.notify();
    });
  }

  // Herdr draws images only from its own folder, so local ones are copied there.
  async loadImages(file, doc) {
    if (!nativeWindows()) return;
    const wanted = [...new Set(doc.pieces.filter((p) => p.type === "image").map((p) => p.src))]
      .filter((src) => PICTURES.test(src.replace(/[?#].*$/, ""))).slice(0, 100);
    if (!wanted.length) return;
    const paths = wanted.map((src) => {
      let path = src.replace(/[?#].*$/, "");
      try { path = decodeURIComponent(path); } catch { /* a literal % */ }
      return resolvePath(parentOf(file), path);
    });
    const r = await powershell(`
      Add-Type -AssemblyName System.Drawing
      $out = ${psQuote(`${appHome()}/data/${MOD}`)}; [void][IO.Directory]::CreateDirectory($out)
      Get-ChildItem -LiteralPath $out -File | Where-Object LastWriteTimeUtc -lt ([DateTime]::UtcNow.AddDays(-7)) | Remove-Item -ErrorAction SilentlyContinue
      $md5 = [Security.Cryptography.MD5]::Create()
      $all = foreach ($p in ${paths.map(psQuote).join(",")}) {
        $f = Get-Item -LiteralPath $p -ErrorAction SilentlyContinue
        if (-not $f -or $f.PSIsContainer -or $f.Length -gt 16MB) { @{}; continue }
        $id = [BitConverter]::ToString($md5.ComputeHash([Text.Encoding]::UTF8.GetBytes("$($f.FullName)|$($f.LastWriteTimeUtc.Ticks)"))).Replace('-', '')
        $name = $id + $f.Extension.ToLower(); $to = Join-Path $out $name
        try { [IO.File]::WriteAllBytes($to, [IO.File]::ReadAllBytes($f.FullName)) } catch { @{}; continue }
        $w = 0; $h = 0
        try { $i = [Drawing.Image]::FromFile($to); $w = $i.Width; $h = $i.Height; $i.Dispose() } catch {}
        @{ name = $name; w = $w; h = $h }
      }
      ConvertTo-Json -Compress -InputObject @($all)`).catch(() => null);
    if (this.file !== file) return;
    let found = [];
    try { found = JSON.parse(r?.stdout || "[]"); } catch { /* no images */ }
    wanted.forEach((src, i) => this.images.set(src, found[i]?.name ? found[i] : { missing: true }));
  }

  jump(anchor, cx) {
    const want = anchor.toLowerCase();
    const heading = this.doc?.headings.find((h) => h.slug === want);
    if (heading) this.scrollTo(heading.piece, cx);
  }

  // Scrolling reveals a piece with the least movement, which leaves one further
  // down at the bottom edge. Coming from the end puts it at the top.
  scrollTo(piece, cx) {
    this.scroll.scroll_to_item(this.doc.pieces.length);
    cx.notify();
    cx.timer.after(32, (cx) => { this.scroll.scroll_to_item(piece); cx.notify(); });
  }

  link(url, cx) {
    if (/^https?:\/\//i.test(url)) return cx.open_url(url);
    if (/^[a-z][a-z0-9+.-]+:/i.test(url)) return;
    const [path, anchor = ""] = url.split("#");
    let to = path.replace(/\?.*$/, ""), at = anchor;
    try { to = decodeURIComponent(to); at = decodeURIComponent(at); } catch { /* a literal % */ }
    if (!to) return this.jump(at, cx);
    const file = resolvePath(parentOf(this.file), to);
    if (/\.(md|markdown|mdx)$/i.test(file)) this.open(file, cx, at);
    else if (/\.html?$/i.test(file)) openInBrowser(file);
    else cx.spawn(async () => { await reveal(file).catch(() => null); });
  }

  setSource(text) {
    this.source?.release();
    this.source = null;
    if (text === null) return;
    const t = theme();
    this.source = EditorState.new({
      language: "markdown", readonly: true, value: text,
      syntax: { heading: t.ansi4, strong: t.foreground, emphasis: t.foreground, code: t.ansi2, quote: t.dim, list: t.ansi5, link: t.ansi6 },
    });
    this.source.set_soft_wrap(true);
  }

  setMode(mode, cx) {
    this.mode = mode;
    this.setSource(mode === "source" ? this.text ?? null : null);
    cx.notify();
  }

  browse(cx) {
    cx.spawn(async (cx) => {
      const files = await pickFiles({ prompt: "Open" }).catch(() => null);
      if (files?.[0]) this.open(files[0], cx);
    });
  }

  piece(p, i, t) {
    if (p.type === "text") {
      return TextView.markdown(`piece-${i}`, p.text).selectable(true).on_link_click((url, cx) => this.link(url, cx));
    }
    const found = this.images.get(p.src);
    if (!found?.name) {
      return div().text_size(12).text_color(t.dim).child(`${found?.missing ? "Image not found" : "Image"}: ${p.alt ? `${p.alt} · ` : ""}${p.src}`);
    }
    const picture = image(`data/${MOD}/${found.name}`).rounded(6);
    if (!found.w) return div().child(picture.max_w(this.pageWidth()));
    const w = Math.min(found.w, this.pageWidth());
    return div().child(picture.w(w).h((found.h * w) / found.w));
  }

  pageWidth() {
    const room = (this.width ?? 800) - 64 - (this.outline ? 220 : 0);
    return Math.max(120, Math.min(820, room));
  }

  toolbar(t) {
    return h_flex().h(36).px(8).gap(4).flex_none().items_center().border_b(1).border_color(t.border)
      .child(button("back", "←", (_e, cx) => {
        const last = this.back.pop();
        if (!last) return this.list(cx);
        this.file = null;
        this.open(last, cx);
      }, { tip: this.back.length ? "Back" : "All files" }))
      .child(div().id("name").flex_1().min_w(0).truncate().text_size(12.5).font_medium().tooltip(this.file).child(baseName(this.file)))
      .when(this.mode === "preview" && this.doc?.headings.length > 1, (el) => el.child(button("outline", "Outline", (_e, cx) => { this.outline = !this.outline; cx.notify(); }, { active: this.outline })))
      .child(button("preview", "Preview", (_e, cx) => this.setMode("preview", cx), { active: this.mode === "preview" }))
      .child(button("source", "Source", (_e, cx) => this.setMode("source", cx), { active: this.mode === "source" }));
  }

  render(cx) {
    const t = theme(), ask = asked(MOD, props()?.view);
    if (ask && ask.stamp !== this.stamp) {
      this.stamp = ask.stamp;
      this.open(ask.file, cx);
    }
    const root = v_flex().id("md-viewer").size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground)
      .on_size_change((size, cx) => { this.width = size.width / (settings()?.zoom || 1); cx.notify(); });
    if (!this.file) {
      return root.child(filePage({ input: this.filter, root: this.root, files: this.files, error: this.error,
        onOpen: (file, cx) => this.open(file, cx), onBrowse: (_e, cx) => this.browse(cx) }));
    }
    root.child(this.toolbar(t));
    if (this.error) return root.child(message(this.error));
    if (!this.doc) return root.child(message("Loading…"));
    if (this.mode === "source") {
      const font = settings();
      return root.child(Editor.new(this.source).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0));
    }
    const top = Math.min(6, ...this.doc.headings.map((h) => h.level));
    return root.child(h_flex().flex_1().min_h(0).items_start()
      .child(v_flex().id("page").h_full().flex_1().min_w(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .px(32).pt(20).gap(12).text_size(14)
        .children(this.doc.pieces.map((p, i) => div().w(this.pageWidth()).flex_none().child(this.piece(p, i, t))))
        .child(div().h(40).flex_none()))
      .when(this.outline, (el) => el.child(v_flex().id("toc").w(220).h_full().flex_none().overflow_y_scrollbar().p(8).border_l(1).border_color(t.border)
        .children(this.doc.headings.map((h, i) => div().id(`h-${i}`).pl(8 + (h.level - top) * 12).pr(6).py(4).flex_none().rounded(6).truncate().cursor_pointer()
          .text_size(12).text_color(h.level === top ? t.foreground : t.muted).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.scrollTo(h.piece, cx)).child(h.text))))));
  }
}

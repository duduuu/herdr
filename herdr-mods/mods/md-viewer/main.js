// Shows a Markdown file and follows it as it changes, pictures, and any other
// text file with its syntax colored. Opened from the command palette, by Ctrl-clicking a
// .md path in a terminal (link.js), or by a click in the Files panel.
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState, InputState, ScrollHandle, TextView } from "gpui-base";
import { appHome, checking, pickFiles, props, readTextFile, settings, theme, window } from "herdr";
import { isMarkdown, languageOf } from "./language.js";
import { parse } from "./markdown.js";
import { asked, baseName, button, currentFolder, filePage, findFiles, message, nativeWindows, openInBrowser, parentOf, powershell, psQuote, resolvePath, reveal } from "./viewer.js";

const MOD = "md-viewer", KINDS = ["md", "markdown", "mdx"];
const MAX_CODE = 400000; // characters; coloring more than this takes too long
const PICTURES = /\.(png|jpe?g|gif|webp|bmp|svg)$/i, SVG = /\.svg$/i;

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
    this.newer = null;
    this.error = null;
    this.images = new Map();
    this.picture = null;
    this.actual = false;
    this.anchor = anchor;
    this.scroll.release();
    this.scroll = ScrollHandle.new();
    this.setSource(null);
    if (PICTURES.test(file)) this.loadPicture(cx);
    this.read(cx);
    cx.notify();
  }

  // An SVG has a source to show too; another picture is only drawn.
  showsPicture() {
    return PICTURES.test(this.file) && !(SVG.test(this.file) && this.mode === "source");
  }

  loadPicture(cx) {
    const file = this.file;
    cx.spawn(async (cx) => {
      const [found] = await this.copyImages([file]);
      if (this.file !== file) return;
      // Windows reads the size of every kind but these two: without one, the file is damaged.
      this.picture = found?.name && (found.w || /\.(svg|webp)$/i.test(file)) ? found : { missing: true };
      cx.notify();
    });
  }

  read(cx) {
    if (this.reading === this.file || (PICTURES.test(this.file) && !SVG.test(this.file))) return;
    const file = this.reading = this.file;
    cx.spawn(async (cx) => {
      let text = null, error = null;
      try {
        text = await readTextFile(file);
        if (text === null) error = "This file is no longer there";
      } catch { error = "Cannot show this file (over 1 MiB, not UTF-8, or unreadable)"; }
      if (this.reading === file) this.reading = null;
      if (this.file !== file) return;
      if (!isMarkdown(file)) return this.gotCode(text, error, cx);
      if (this.text === text && this.error === error) return;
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

  // A changed file waits for a click: new text puts the editor back at its top,
  // which would make a file that is being written unreadable.
  gotCode(text, error, cx) {
    if (text?.includes("\0")) { text = null; error = "Binary file · no text preview"; }
    const first = this.text == null;
    if (first ? this.text === text && this.error === error : this.text === text && !this.error) {
      if (!this.newer) return;
      this.newer = null;
      return cx.notify();
    }
    if (first || text === null) {
      this.text = text;
      this.error = error;
      this.newer = null;
      this.setSource(text);
    } else if (this.newer === text) return;
    else this.newer = text;
    cx.notify();
  }

  async loadImages(file, doc) {
    const wanted = [...new Set(doc.pieces.filter((p) => p.type === "image").map((p) => p.src))]
      .filter((src) => PICTURES.test(src.replace(/[?#].*$/, ""))).slice(0, 100);
    if (!wanted.length) return;
    const paths = wanted.map((src) => {
      let path = src.replace(/[?#].*$/, "");
      try { path = decodeURIComponent(path); } catch { /* a literal % */ }
      return resolvePath(parentOf(file), path);
    });
    const found = await this.copyImages(paths);
    if (this.file !== file) return;
    wanted.forEach((src, i) => this.images.set(src, found[i]?.name ? found[i] : { missing: true }));
  }

  // Herdr draws images only from its own folder, so local ones are copied there.
  // One { name, w, h } for each path: empty when it can't be shown, w 0 when its size is unknown.
  async copyImages(paths) {
    if (!nativeWindows()) return [];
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
    try { return JSON.parse(r?.stdout || "[]"); } catch { return []; }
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
    if (isMarkdown(file) || PICTURES.test(file)) this.open(file, cx, at);
    else if (/\.html?$/i.test(file)) openInBrowser(file);
    else cx.spawn(async () => { await reveal(file).catch(() => null); });
  }

  setSource(text) {
    this.source?.release();
    this.source = null;
    if (text === null) return;
    const t = theme(), markdown = isMarkdown(this.file);
    this.source = EditorState.new({
      language: markdown ? "markdown" : languageOf(this.file), readonly: true, soft_wrap: markdown,
      value: !markdown && text.length > MAX_CODE ? `${text.slice(0, MAX_CODE)}\n… (file truncated)` : text,
      syntax: markdown
        ? { heading: t.ansi4, strong: t.foreground, emphasis: t.foreground, code: t.ansi2, quote: t.dim, list: t.ansi5, link: t.ansi6 }
        : { property: t.ansi4, tag: t.ansi4, attribute: t.ansi3, string: t.ansi2, "string.escape": t.ansi6, number: t.ansi3, boolean: t.ansi5, constant: t.ansi6,
          keyword: t.ansi5, operator: t.ansi6, function: t.ansi4, type: t.ansi3, comment: t.dim, punctuation: t.muted },
    });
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

  // How much a picture shrinks to fit the pane; it is never enlarged.
  fit() {
    const { w, h } = this.picture ?? {};
    return w ? Math.min(1, Math.max(80, (this.width ?? 800) - 32) / w, Math.max(80, (this.height ?? 600) - 36 - 32) / h) : 1;
  }

  pictureView(t) {
    const p = this.picture;
    if (!p) return message("Loading…");
    if (p.missing) return message(nativeWindows() ? "Cannot show this picture (over 16 MB, missing, or unreadable)" : "Pictures are shown on Windows only");
    const scale = this.actual ? 1 : this.fit(), drawn = image(`data/${MOD}/${p.name}`);
    return div().id("picture").flex_1().min_h(0).overflow_scrollbar().p(16)
      .child(div().flex_none().child(p.w ? drawn.w(p.w * scale).h(p.h * scale) : drawn.max_w(Math.max(80, (this.width ?? 800) - 32))));
  }

  pageWidth() {
    const room = (this.width ?? 800) - 64 - (this.outline ? 220 : 0);
    return Math.max(120, Math.min(820, room));
  }

  toolbar(t) {
    const markdown = isMarkdown(this.file), picture = this.showsPicture() ? this.picture : null;
    return h_flex().h(36).px(8).gap(4).flex_none().items_center().border_b(1).border_color(t.border)
      .when(markdown || this.back.length > 0, (el) => el.child(button("back", "←", (_e, cx) => {
        const last = this.back.pop();
        if (!last) return this.list(cx);
        this.file = null;
        this.open(last, cx);
      }, { tip: this.back.length ? "Back" : "All files" })))
      .child(div().id("name").when(!markdown && !this.back.length, (el) => el.pl(8)).flex_1().min_w(0).truncate().text_size(12.5).font_medium().tooltip(this.file).child(baseName(this.file)))
      .when(this.newer != null, (el) => el.child(button("reload", "Changed · Reload", (_e, cx) => {
        this.text = this.newer;
        this.newer = null;
        this.setSource(this.text);
        if (PICTURES.test(this.file)) this.loadPicture(cx);
        cx.notify();
      }, { active: true })))
      .when(picture?.w > 0, (el) => el.child(div().flex_none().px(4).text_size(12).text_color(t.dim).child(`${picture.w} × ${picture.h}`)))
      .when(picture?.w > 0 && this.fit() < 1, (el) => el.child(button("actual", "100%", (_e, cx) => { this.actual = !this.actual; cx.notify(); }, { active: this.actual, tip: "Actual size" })))
      .when(markdown && this.mode === "preview" && this.doc?.headings.length > 1, (el) => el.child(button("outline", "Outline", (_e, cx) => { this.outline = !this.outline; cx.notify(); }, { active: this.outline })))
      .when(markdown || SVG.test(this.file), (el) => el
        .child(button("preview", "Preview", (_e, cx) => this.setMode("preview", cx), { active: this.mode === "preview" }))
        .child(button("source", "Source", (_e, cx) => this.setMode("source", cx), { active: this.mode === "source" })));
  }

  render(cx) {
    const t = theme(), ask = asked(MOD, props()?.view);
    if (ask && ask.stamp !== this.stamp) {
      this.stamp = ask.stamp;
      // Not here: Herdr refuses new scroll and editor states while a view renders.
      cx.timer.after(0, (cx) => this.open(ask.file, cx));
    }
    const root = v_flex().id("md-viewer").size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground)
      .on_size_change((size, cx) => { const zoom = settings()?.zoom || 1; this.width = size.width / zoom; this.height = size.height / zoom; cx.notify(); });
    if (!this.file) {
      return root.child(filePage({ input: this.filter, root: this.root, files: this.files, error: this.error,
        onOpen: (file, cx) => this.open(file, cx), onBrowse: (_e, cx) => this.browse(cx) }));
    }
    root.child(this.toolbar(t));
    if (this.showsPicture()) return root.child(this.pictureView(t));
    if (this.error) return root.child(message(this.error));
    const code = !isMarkdown(this.file);
    if (code ? !this.source : !this.doc) return root.child(message("Loading…"));
    if (code || this.mode === "source") {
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

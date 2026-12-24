// Cuts a Markdown document into pieces that render on their own, so the
// outline can scroll to a heading and local images can be drawn between them.

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/;
const IMAGE = /^ {0,3}!\[([^\]]*)\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["'(].*["')])?\s*\)\s*$/;
const DEFINITION = /^ {0,3}\[[^\]]+\]:\s*\S+/;
const BLOCK_TAG = /<(\/?)(details|div|table|center|picture|section)\b[^>]*>/gi;
const MAX_PIECES = 300;

const plain = (text) => text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>]+>/g, "").replace(/[*`~]|\b_|_\b/g, "").trim();

// GitHub's anchor for a heading.
export function slug(text) {
  return plain(text).toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
}

// YAML front matter shows as a code block instead of a rule and a heading.
function frontMatter(lines) {
  if (lines[0]?.trim() !== "---") return lines;
  const end = lines.findIndex((l, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(l));
  if (end < 2) return lines;
  return ["```yaml", ...lines.slice(1, end), "```", ...lines.slice(end + 1)];
}

function split(lines, deepest) {
  const pieces = [], headings = [], definitions = [], slugs = new Map();
  let current = [], fence = null, open = 0;
  const flush = () => {
    if (current.some((l) => l.trim())) pieces.push({ type: "text", text: current.join("\n") });
    current = [];
  };
  for (const line of lines) {
    const mark = FENCE.exec(line);
    if (fence) {
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null;
      current.push(line);
      continue;
    }
    if (mark && !(mark[1][0] === "`" && mark[2].includes("`"))) {
      fence = mark[1];
      current.push(line);
      continue;
    }
    const heading = HEADING.exec(line), image = IMAGE.exec(line);
    if (heading) {
      const level = heading[1].length, base = slug(heading[2]), seen = slugs.get(base) ?? 0;
      slugs.set(base, seen + 1);
      if (open <= 0 && level <= deepest) flush();
      headings.push({ level, text: plain(heading[2]), slug: seen ? `${base}-${seen}` : base, piece: pieces.length });
    } else if (image && open <= 0 && !/^[a-z][a-z0-9+.-]+:/i.test(image[2] ?? image[3])) {
      flush();
      pieces.push({ type: "image", alt: image[1], src: image[2] ?? image[3] });
      continue;
    } else if (DEFINITION.test(line)) {
      definitions.push(line);
    }
    for (const tag of line.replace(/`[^`]*`/g, "").matchAll(BLOCK_TAG)) open = Math.max(0, open + (tag[1] ? -1 : 1));
    current.push(line);
  }
  flush();
  // [text][ref] links need their definition in the piece they're in.
  if (definitions.length && pieces.length > 1) {
    for (const p of pieces) if (p.type === "text" && p.text.includes("[")) p.text += `\n\n${definitions.join("\n")}`;
  }
  return { pieces, headings };
}

export function parse(text) {
  const lines = frontMatter(text.replace(/^\uFEFF/, "").split(/\r?\n/));
  let result;
  for (const deepest of [6, 2, 1, 0]) {
    result = split(lines, deepest);
    if (result.pieces.length <= MAX_PIECES) break;
  }
  return result;
}

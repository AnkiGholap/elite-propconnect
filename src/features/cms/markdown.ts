export type Inline =
  | { t: "text"; v: string }
  | { t: "strong" | "em"; c: Inline[] }
  | { t: "code"; v: string }
  | { t: "link"; href: string; c: Inline[] };

export type Block =
  | { t: "h2" | "h3"; c: Inline[] }
  | { t: "p"; c: Inline[] }
  | { t: "ul" | "ol"; items: Inline[][] }
  | { t: "quote"; c: Inline[] }
  | { t: "code"; v: string }
  | { t: "hr" };

const STRIP_CONTROL = new RegExp("[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]", "g");
const MAX_INPUT = 120_000;
const MAX_DEPTH = 4;
const CONTROL = new RegExp("[\u0000-\u001f\u007f\u200b-\u200d\u2028\u2029]", "g");

/** Only root-relative paths and http(s)/mailto/tel URLs survive; everything else (javascript:, data:, //host) is dropped. */
export function safeHref(raw: string): string | null {
  const value = raw.replace(CONTROL, "").trim();
  if (!value || value.length > 2000 || /\s/.test(value)) return null;
  if (value.startsWith("/")) return value.startsWith("//") || value.includes("\\") ? null : value;
  if (value.startsWith("#")) return value;
  if (/^mailto:[^\s<>]+$/i.test(value) || /^tel:\+?[\d\s()-]+$/i.test(value)) return value;
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export const isExternalHref = (href: string) => /^https?:\/\//i.test(href);

function parseInline(src: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push({ t: "text", v: buf });
    buf = "";
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === "\\" && i + 1 < src.length && /[\`*[\]()_#>-]/.test(src[i + 1]!)) {
      buf += src[i + 1];
      i += 2;
      continue;
    }
    if (ch === "`") {
      const end = src.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        out.push({ t: "code", v: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (depth < MAX_DEPTH && ch === "*") {
      const double = src.startsWith("**", i);
      const mark = double ? "**" : "*";
      const end = src.indexOf(mark, i + mark.length);
      if (end > i + mark.length) {
        flush();
        out.push({ t: double ? "strong" : "em", c: parseInline(src.slice(i + mark.length, end), depth + 1) });
        i = end + mark.length;
        continue;
      }
    }
    if (depth < MAX_DEPTH && ch === "[") {
      const close = src.indexOf("](", i + 1);
      if (close > i) {
        const urlEnd = src.indexOf(")", close + 2);
        if (urlEnd > close) {
          const label = src.slice(i + 1, close);
          const href = safeHref(src.slice(close + 2, urlEnd));
          flush();
          const children = parseInline(label, depth + 1);
          if (href) out.push({ t: "link", href, c: children });
          else out.push(...children);
          i = urlEnd + 1;
          continue;
        }
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

/** Parses a small, closed markdown subset into a typed tree. Raw HTML is never interpreted: `<` stays literal text. */
export function parseMarkdown(source: string): Block[] {
  const lines = source.slice(0, MAX_INPUT).replace(/\r\n?/g, "\n").replace(CONTROL.source ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g : "", "").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) blocks.push({ t: "p", c: parseInline(para.join(" ")) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) {
      flushPara();
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith("```")) code.push(lines[i++]!);
      blocks.push({ t: "code", v: code.join("\n") });
      continue;
    }
    if (!trimmed) {
      flushPara();
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      flushPara();
      blocks.push({ t: "hr" });
      continue;
    }
    const h = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (h) {
      flushPara();
      blocks.push({ t: h[1]!.length <= 2 ? "h2" : "h3", c: parseInline(h[2]!.replace(/\s+#+$/, "")) });
      continue;
    }
    if (/^>\s?/.test(trimmed)) {
      flushPara();
      const q: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i]!.trim())) q.push(lines[i++]!.trim().replace(/^>\s?/, ""));
      i--;
      blocks.push({ t: "quote", c: parseInline(q.join(" ")) });
      continue;
    }
    const li = /^([-*]|\d+[.)])\s+(.+)$/.exec(trimmed);
    if (li) {
      flushPara();
      const ordered = /\d/.test(li[1]!);
      const items: Inline[][] = [];
      while (i < lines.length) {
        const m = /^([-*]|\d+[.)])\s+(.+)$/.exec(lines[i]!.trim());
        if (!m || /\d/.test(m[1]!) !== ordered) break;
        items.push(parseInline(m[2]!));
        i++;
      }
      i--;
      blocks.push({ t: ordered ? "ol" : "ul", items });
      continue;
    }
    para.push(trimmed);
  }
  flushPara();
  return blocks;
}

const inlineText = (nodes: Inline[]): string =>
  nodes.map((n) => (n.t === "text" || n.t === "code" ? n.v : inlineText(n.c))).join("");

export function plainText(blocks: Block[]): string {
  return blocks
    .map((b) => {
      if (b.t === "hr") return "";
      if (b.t === "code") return b.v;
      if ("items" in b) return b.items.map(inlineText).join(" ");
      return inlineText(b.c);
    })
    .join(" ");
}

export const wordCount = (text: string) => (text.trim().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;
export const markdownWordCount = (source: string) => wordCount(plainText(parseMarkdown(source)));

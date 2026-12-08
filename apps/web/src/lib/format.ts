/**
 * Message formatting: a small Markdown subset parsed into a tree that React renders.
 * Raw HTML is never produced, so message text can't inject markup.
 *
 * Blocks: ``` code blocks ```, > quotes, - bullet lists, 1. numbered lists, paragraphs.
 * Inline: `code`, **bold**, _italic_ or *italic*, ~~strikethrough~~, and links.
 */

export type Inline =
  | { t: "text"; v: string }
  | { t: "code"; v: string }
  | { t: "link"; href: string; v: string }
  | { t: "b" | "i" | "s"; c: Inline[] };

export type Block =
  | { type: "p"; c: Inline[] }
  | { type: "code"; text: string }
  | { type: "quote"; blocks: Block[] }
  | { type: "ul"; items: Inline[][] }
  | { type: "ol"; start: number; items: Inline[][] };

// Only http(s) links and in-app meeting links become clickable.
const LINK = String.raw`https?:\/\/[^\s<]+|\/m\/[0-9a-f-]{36}`;

/**
 * Alternatives in priority order. At a given position the first alternative wins, and the
 * earliest position wins overall. Emphasis must hug its text (`** x**` stays literal), and
 * `_` / `*` must not touch letters or digits outside, so snake_case and 2*3*4 stay as typed.
 */
const INLINE_RE = new RegExp(
  [
    "`([^`\\n]+)`",
    `(${LINK})`,
    String.raw`\*\*(?=\S)([^\n]*?\S)\*\*`,
    String.raw`~~(?=\S)([^\n]*?\S)~~`,
    String.raw`(?<![\p{L}\p{N}_])_(?=\S)([^\n]*?\S)_(?![\p{L}\p{N}_])`,
    String.raw`(?<![\p{L}\p{N}*])\*(?=[^\s*])([^\n]*?[^\s*])\*(?![\p{L}\p{N}*])`,
  ].join("|"),
  "gu",
);

/** Drops sentence punctuation that follows a link, keeping a closing bracket that belongs to it. */
function trimLink(url: string) {
  let end = url.length;
  while (end > 0) {
    const ch = url[end - 1];
    if (".,;:!?'\"".includes(ch)) end--;
    else if (ch === ")" && (url.slice(0, end).match(/\(/g)?.length ?? 0) < (url.slice(0, end).match(/\)/g)?.length ?? 0)) end--;
    else break;
  }
  return url.slice(0, end);
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const pushText = (v: string) => {
    if (!v) return;
    const last = out[out.length - 1];
    if (last?.t === "text") last.v += v;
    else out.push({ t: "text", v });
  };

  let pos = 0;
  INLINE_RE.lastIndex = 0;
  for (let m = INLINE_RE.exec(text); m; m = INLINE_RE.exec(text)) {
    const [whole, code, link, bold, strike, under, star] = m;
    pushText(text.slice(pos, m.index));
    let consumed = whole.length;
    if (code !== undefined) out.push({ t: "code", v: code });
    else if (link !== undefined) {
      const href = trimLink(link);
      out.push({ t: "link", href, v: href });
      consumed = href.length;
    } else if (bold !== undefined) out.push({ t: "b", c: parseInline(bold) });
    else if (strike !== undefined) out.push({ t: "s", c: parseInline(strike) });
    else out.push({ t: "i", c: parseInline((under ?? star)!) });
    pos = m.index + consumed;
    INLINE_RE.lastIndex = pos;
  }
  pushText(text.slice(pos));
  return out;
}

const FENCE_RE = /^\s*```/;
const QUOTE_RE = /^\s*> ?/;
const BULLET_RE = /^\s*[-*•]\s+/;
const NUMBER_RE = /^\s*(\d{1,9})[.)]\s+/;

export function parseBlocks(body: string): Block[] {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];

  const flushPara = () => {
    // Blank lines only separate blocks; inside a paragraph they are kept as typed.
    while (para.length && !para[0].trim()) para.shift();
    while (para.length && !para[para.length - 1].trim()) para.pop();
    if (para.length) blocks.push({ type: "p", c: parseInline(para.join("\n")) });
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (FENCE_RE.test(line)) {
      const close = lines.findIndex((l, j) => j > i && FENCE_RE.test(l));
      if (close !== -1) {
        flushPara();
        blocks.push({ type: "code", text: lines.slice(i + 1, close).join("\n") });
        i = close;
        continue;
      }
      // An unclosed fence is just text.
    }

    if (QUOTE_RE.test(line)) {
      flushPara();
      const inner: string[] = [];
      while (i < lines.length && QUOTE_RE.test(lines[i])) inner.push(lines[i++].replace(QUOTE_RE, ""));
      i--;
      blocks.push({ type: "quote", blocks: parseBlocks(inner.join("\n")) });
      continue;
    }

    if (BULLET_RE.test(line)) {
      flushPara();
      const items: Inline[][] = [];
      while (i < lines.length && BULLET_RE.test(lines[i])) items.push(parseInline(lines[i++].replace(BULLET_RE, "")));
      i--;
      blocks.push({ type: "ul", items });
      continue;
    }

    const num = NUMBER_RE.exec(line);
    if (num) {
      flushPara();
      const items: Inline[][] = [];
      while (i < lines.length && NUMBER_RE.test(lines[i])) items.push(parseInline(lines[i++].replace(NUMBER_RE, "")));
      i--;
      blocks.push({ type: "ol", start: Number(num[1]), items });
      continue;
    }

    para.push(line);
  }
  flushPara();
  return blocks;
}

function inlineText(nodes: Inline[]): string {
  return nodes.map((n) => ("c" in n ? inlineText(n.c) : n.v)).join("");
}

/** The message as plain text without formatting marks, for previews and notifications. */
export function toPlainText(body: string): string {
  const walk = (blocks: Block[]): string[] =>
    blocks.flatMap((b) => {
      if (b.type === "p") return [inlineText(b.c)];
      if (b.type === "code") return [b.text];
      if (b.type === "quote") return walk(b.blocks);
      return b.items.map(inlineText);
    });
  return walk(parseBlocks(body)).join("\n");
}

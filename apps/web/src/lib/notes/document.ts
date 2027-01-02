/**
 * What a page holds: the document of its editor, block by block. The API keeps
 * the same closed list (`note_document.py`), and refuses what is not in it.
 */
export interface Block {
  type: string;
  attrs?: Record<string, unknown>;
  content?: Block[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
}
export type Doc = Record<string, unknown>;

export const VERSION = 1;
/** As deep as the API lets a page go. */
export const MAX_DEPTH = 20;

export const COLORS = ["gray", "yellow", "green", "blue", "purple", "pink"] as const;
export type Color = (typeof COLORS)[number];
export const isColor = (value: unknown): value is Color => COLORS.includes(value as Color);

/** Nothing but the web: no `javascript:`, no `data:`. */
export const isWebAddress = (address: string) =>
  address.length <= 2_000 && /^https?:\/\/[^\s]+$/i.test(address);

export const emptyDoc = (): Doc => ({
  type: "doc", attrs: { version: VERSION }, content: [{ type: "paragraph" }],
});

const TEXTS = new Set(["paragraph", "heading", "detailsSummary", "codeBlock"]);
const KNOWN = new Set([
  ...TEXTS, "doc", "blockquote", "bulletList", "orderedList", "listItem", "taskList", "taskItem",
  "details", "detailsContent", "callout", "table", "tableRow", "tableCell", "tableHeader",
  "horizontalRule", "pageBlock", "pageMention", "hardBreak", "text",
]);
const MARKS = new Set(["bold", "italic", "underline", "strike", "code", "link", "highlight"]);

const inside = (block: Block) => block.content ?? [];

function* blocks(block: Block): Generator<Block> {
  yield block;
  for (const child of inside(block)) yield* blocks(child);
}

/** Written by this version of the app, or by one it can follow. */
export const isKnown = (doc: Doc): boolean =>
  (doc.attrs as { version?: number } | undefined)?.version === VERSION &&
  [...blocks(doc as unknown as Block)].every(
    ({ type, marks = [] }) => KNOWN.has(type) && marks.every((mark) => MARKS.has(mark.type)),
  );

const words = (block: Block): string =>
  block.type === "text" ? (block.text ?? "") : block.type === "hardBreak" ? " " : inside(block).map(words).join("");

/** Line by line, for a screen that cannot draw its blocks. */
export function linesOf(doc: Doc): string[] {
  const lines = (block: Block): string[] => {
    const own = inside(block);
    if (TEXTS.has(block.type) || own.some(({ type }) => type === "text")) return [words(block)];
    return block.text ? [block.text] : own.flatMap(lines);
  };
  return lines(doc as unknown as Block).filter((line) => line.trim());
}

/** What this version cannot draw, as plain text. It is only to be read. */
export const asPlainText = (doc: Doc): Doc => ({
  type: "doc",
  attrs: { version: VERSION },
  content: [
    ...linesOf(doc).map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
    { type: "paragraph" },
  ],
});

/** How a page begins, as the API says it in its list. */
export function excerptOf(doc: Doc): string {
  let found = "";
  for (const line of linesOf(doc)) {
    const text = line.replace(/\s+/g, " ").trim();
    found += `${found && !/[.:;,?!…]$/.test(found) ? "." : ""}${found ? " " : ""}${text}`;
    if (found.length >= 160) break;
  }
  return found.slice(0, 160);
}

export const pagesIn = (doc: Doc): string[] =>
  [...blocks(doc as unknown as Block)]
    .filter(({ type }) => type === "pageBlock")
    .map(({ attrs }) => String(attrs?.id));

/** Every block with its own, changed by `change`; null takes it away. */
function changed(doc: Doc, change: (block: Block) => Block | null): Doc {
  const through = (block: Block): Block | null => {
    const next = change(block);
    if (!next?.content) return next;
    const content = next.content.map(through).filter((child) => child !== null);
    // No block is left without anything inside.
    return { ...next, content: content.length || !next.content.length ? content : [{ type: "paragraph" }] };
  };
  return through(doc as unknown as Block) as unknown as Doc;
}

export const withoutPages = (doc: Doc, pages: readonly string[]): Doc =>
  changed(doc, (block) =>
    block.type === "pageBlock" && pages.includes(String(block.attrs?.id)) ? null : block);

/** For another page, which has none of these inside. */
export const pagesAsMentions = (doc: Doc): Doc =>
  changed(doc, (block) =>
    block.type === "pageBlock"
      ? { type: "paragraph", content: [{ type: "pageMention", attrs: block.attrs }] }
      : block);

/** With the blocks of these pages too, next to the one that comes before in `like`. */
export function withPages(doc: Doc, pages: readonly string[], like: Doc): Doc {
  const order = pagesIn(like);
  return pages.reduce((now, id) => {
    if (pagesIn(now).includes(id)) return now;
    const block: Block = { type: "pageBlock", attrs: { id } };
    const before = order[order.indexOf(id) - 1];
    let placed = false;
    const next = changed(now, (one) => {
      const at = inside(one).findIndex((child) => child.type === "pageBlock" && child.attrs?.id === before);
      if (placed || !before || at < 0) return one;
      placed = true;
      return { ...one, content: [...inside(one).slice(0, at + 1), block, ...inside(one).slice(at + 1)] };
    });
    return placed ? next : { ...now, content: [...inside(now as unknown as Block), block] };
  }, doc);
}

/** The same whatever the order of its keys, which the database does not keep. */
export function isSame(one: unknown, other: unknown): boolean {
  if (one === other) return true;
  if (typeof one !== "object" || typeof other !== "object" || !one || !other) return false;
  if (Array.isArray(one) !== Array.isArray(other)) return false;
  const a = one as Record<string, unknown>;
  const b = other as Record<string, unknown>;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => key in b && isSame(a[key], b[key]));
}

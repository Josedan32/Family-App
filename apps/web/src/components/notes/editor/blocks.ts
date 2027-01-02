import type { Editor } from "@tiptap/core";
import { Fragment, type Node as PMNode, type Schema } from "@tiptap/pm/model";
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { canJoin } from "@tiptap/pm/transform";

import {
  IconCaretCircleRight, IconCheckSquare, IconCodeBlock, IconLightbulb, IconListBullets,
  IconListNumbers, IconQuotes, IconTextH1, IconTextH2, IconTextH3, IconTextT, type IconComponent,
} from "@/components/ui/Icons";
import type { Color } from "@/lib/notes/document";

/** A block, where it begins. */
export interface Target {
  node: PMNode;
  pos: number;
}

export type Kind =
  | "text" | "h1" | "h2" | "h3" | "bullets" | "numbers" | "boxes" | "toggle" | "callout" | "quote" | "code";

export const KINDS: Record<Kind, { label: string; hint: string; words: string; Icon: IconComponent }> = {
  text: { label: "Texto", hint: "Un párrafo", words: "parrafo normal", Icon: IconTextT },
  h1: { label: "Título grande", hint: "Para partes principales", words: "h1 encabezado 1", Icon: IconTextH1 },
  h2: { label: "Título mediano", hint: "Para secciones", words: "h2 encabezado 2", Icon: IconTextH2 },
  h3: { label: "Título pequeño", hint: "Para subsecciones", words: "h3 encabezado 3", Icon: IconTextH3 },
  bullets: { label: "Lista", hint: "Con viñetas", words: "puntos bullet", Icon: IconListBullets },
  numbers: { label: "Lista numerada", hint: "Uno, dos, tres", words: "numeros pasos", Icon: IconListNumbers },
  boxes: { label: "Casillas", hint: "Para marcar lo hecho", words: "tareas pendientes todo check", Icon: IconCheckSquare },
  toggle: { label: "Desplegable", hint: "Esconde lo que tiene adentro", words: "toggle plegar", Icon: IconCaretCircleRight },
  callout: { label: "Destacado", hint: "Un recuadro con color", words: "callout aviso nota", Icon: IconLightbulb },
  quote: { label: "Cita", hint: "Algo que dijo alguien", words: "quote", Icon: IconQuotes },
  code: { label: "Código", hint: "Con su propia letra", words: "code comando", Icon: IconCodeBlock },
};

const HOLDERS = new Set(["doc", "callout", "detailsContent", "blockquote", "tableCell", "tableHeader"]);
const ITEMS = new Set(["listItem", "taskItem"]);
const LISTS = { bullets: "bulletList", numbers: "orderedList", boxes: "taskList" } as const;

/** The block where the cursor is. A table counts whole, unless `inCell`. */
export function targetOf({ doc, selection }: EditorState, inCell = false): Target | null {
  if (selection instanceof NodeSelection && selection.node.isBlock) {
    return { node: selection.node, pos: selection.from };
  }
  const { $from } = selection;
  for (let depth = 1; !inCell && depth <= $from.depth; depth++) {
    if ($from.node(depth).type.name === "table") return { node: $from.node(depth), pos: $from.before(depth) };
  }
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (ITEMS.has(node.type.name) || HOLDERS.has($from.node(depth - 1).type.name)) {
      return { node, pos: $from.before(depth) };
    }
  }
  const node = doc.nodeAt(selection.from);
  return node ? { node, pos: selection.from } : null;
}

/** The same block, if it is still there. */
export const stillThere = ({ doc }: EditorState, { node, pos }: Target): Target | null => {
  const now = pos <= doc.content.size ? doc.nodeAt(pos) : null;
  return now?.type === node.type ? { node: now, pos } : null;
};

/** The words it begins with, and the blocks that follow them. */
function takenApart({ type, firstChild, content, textContent }: PMNode, schema: Schema): [Fragment, readonly PMNode[]] {
  if (type.name === "details") {
    const [summary, more] = content.content;
    return [summary.content, more.content.content];
  }
  if (type.name === "codeBlock") return [textContent ? Fragment.from(schema.text(textContent)) : Fragment.empty, []];
  if (type.inlineContent) return [content, []];
  if (firstChild?.type.inlineContent && firstChild.type.name !== "codeBlock") {
    return [firstChild.content, content.content.slice(1)];
  }
  return [Fragment.empty, content.content];
}

const plain = (words: Fragment) => words.textBetween(0, words.size, "", " ");

function made(kind: Kind, words: Fragment, more: readonly PMNode[], { nodes, text }: Schema): PMNode[] {
  const paragraph = nodes.paragraph.create(null, words);
  const only = (content: string) => (content ? text(content) : null);
  switch (kind) {
    case "text":
      return [paragraph, ...more];
    case "h1":
    case "h2":
    case "h3":
      return [nodes.heading.create({ level: Number(kind[1]) }, words), ...more];
    case "bullets":
    case "numbers":
    case "boxes": {
      const item = kind === "boxes" ? nodes.taskItem : nodes.listItem;
      return [nodes[LISTS[kind]].create(null, item.create(null, [paragraph, ...more]))];
    }
    case "toggle":
      return [nodes.details.create({ open: true }, [
        nodes.detailsSummary.create(null, only(plain(words))),
        nodes.detailsContent.create(null, more.length ? more : nodes.paragraph.create()),
      ])];
    case "callout":
      return [nodes.callout.create(null, [paragraph, ...more])];
    case "quote":
      return [nodes.blockquote.create(null, [paragraph, ...more])];
    case "code":
      return [nodes.codeBlock.create(null, only(plain(words))), ...more];
  }
}

/** Turns a block into another kind, keeping what it says and what it has inside. */
export function convert(editor: Editor, target: Target, kind: Kind) {
  const { state, view } = editor;
  const { tr, schema } = state;
  const [words, more] = takenApart(target.node, schema);
  const blocks = made(kind, words, more, schema);
  const $pos = state.doc.resolve(target.pos);
  let start = target.pos;
  let end = start + target.node.nodeSize;

  if (ITEMS.has(target.node.type.name)) {
    // Out of its list, which goes on after it.
    const list = $pos.parent;
    const at = $pos.index();
    const before = list.content.content.slice(0, at);
    const after = list.content.content.slice(at + 1);
    start = $pos.before();
    end = $pos.after();
    if (before.length) {
      blocks.unshift(list.copy(Fragment.from(before)));
      start += blocks[0].nodeSize;
    }
    if (after.length) blocks.push(list.copy(Fragment.from(after)));
    tr.replaceWith($pos.before(), end, blocks);
  } else {
    tr.replaceWith(start, end, blocks);
  }
  const first = Selection.near(tr.doc.resolve(start + 1));
  tr.setSelection(first.empty ? TextSelection.create(tr.doc, first.$from.end()) : first);
  joinAround(tr, start);
  view.dispatch(tr.scrollIntoView());
}

/** A list next to another of its kind is the same list. */
function joinAround(tr: Transaction, start: number) {
  const node = tr.doc.nodeAt(start);
  if (!node || !Object.values(LISTS).some((name) => name === node.type.name)) return;
  for (const edge of [start + node.nodeSize, start]) {
    const { nodeBefore, nodeAfter } = tr.doc.resolve(edge);
    if (nodeBefore && nodeAfter?.type === nodeBefore.type && canJoin(tr.doc, edge)) tr.join(edge);
  }
}

const isEmptyText = (node: PMNode | null | undefined) =>
  node?.type.name === "paragraph" && node.content.size === 0;

/** Puts blocks where the cursor is, or after that block if it says something. */
function put(editor: Editor, blocks: PMNode[]): { tr: Transaction; pos: number } | null {
  const target = targetOf(editor.state, true);
  if (!target) return null;
  const { tr, schema } = editor.state;
  let { pos } = target;
  const item = ITEMS.has(target.node.type.name);
  if (isEmptyText(target.node)) {
    tr.replaceWith(pos, pos + target.node.nodeSize, blocks);
  } else {
    // Of a list, it goes inside of the item.
    pos += target.node.nodeSize - (item ? 1 : 0);
    tr.insert(pos, blocks);
  }
  const end = tr.doc.resolve(pos + blocks.reduce((size, { nodeSize }) => size + nodeSize, 0));
  if (!end.nodeAfter) tr.insert(end.pos, schema.nodes.paragraph.create());
  return { tr, pos };
}

/** A new block of that kind, or the empty one where it was asked for. */
export function start(editor: Editor, kind: Kind) {
  const target = targetOf(editor.state, true);
  if (!target) return;
  const empty = target.node.content.size === 0 || ITEMS.has(target.node.type.name);
  if (!empty) {
    const { tr, schema } = editor.state;
    const pos = target.pos + target.node.nodeSize;
    tr.insert(pos, schema.nodes.paragraph.create());
    editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)));
  }
  const now = targetOf(editor.state, true);
  if (now) convert(editor, now, kind);
}

export function addLine(editor: Editor) {
  const done = put(editor, [editor.schema.nodes.horizontalRule.create()]);
  if (!done) return;
  const { tr, pos } = done;
  editor.view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(pos + 1))).scrollIntoView());
}

export function addTable(editor: Editor) {
  const { table, tableRow, tableHeader, tableCell } = editor.schema.nodes;
  const row = (cell: typeof tableCell) =>
    tableRow.create(null, Array.from({ length: 3 }, () => cell.createAndFill()!));
  const done = put(editor, [table.create(null, [row(tableHeader), row(tableCell), row(tableCell)])]);
  if (!done) return;
  const { tr, pos } = done;
  editor.view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(pos + 4))).scrollIntoView());
}

export function addPage(editor: Editor, id: string) {
  const done = put(editor, [editor.schema.nodes.pageBlock.create({ id })]);
  if (done) editor.view.dispatch(done.tr);
}

/** An empty line after a block, with the menu of blocks open in it. */
export function addAfter(editor: Editor, { node, pos }: Target) {
  const { tr, schema } = editor.state;
  const after = pos + node.nodeSize;
  const line = schema.nodes.paragraph.create();
  tr.insert(after, ITEMS.has(node.type.name) ? node.type.create(null, line) : line);
  const { from } = Selection.near(tr.doc.resolve(after + 1));
  tr.setSelection(TextSelection.create(tr.doc, from)).insertText("/");
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
}

export function canMove({ doc }: EditorState, { pos }: Target, step: 1 | -1): boolean {
  const $pos = doc.resolve(pos);
  const to = $pos.index() + step;
  return to >= 0 && to < $pos.parent.childCount;
}

export function move(editor: Editor, target: Target, step: 1 | -1): boolean {
  const { state, view } = editor;
  if (!canMove(state, target, step)) return false;
  const { node, pos } = target;
  const $pos = state.doc.resolve(pos);
  const other = $pos.parent.child($pos.index() + step);
  const to = step < 0 ? pos - other.nodeSize : pos + other.nodeSize;
  const from = Math.min(pos, to);
  const tr = state.tr.replaceWith(
    from, from + node.nodeSize + other.nodeSize, step < 0 ? [node, other] : [other, node],
  );
  const { anchor, head } = state.selection;
  const has = (at: number) => at > pos && at < pos + node.nodeSize;
  if (has(anchor) && has(head)) {
    tr.setSelection(TextSelection.between(tr.doc.resolve(anchor - pos + to), tr.doc.resolve(head - pos + to)));
  } else {
    tr.setSelection(Selection.near(tr.doc.resolve(to + 1)));
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}

/** Without the pages it has inside: a page is in one place. */
function withoutPages(node: PMNode): PMNode | null {
  if (node.type.name === "pageBlock") return null;
  if (node.isTextblock || !node.content.size) return node;
  const inside = node.content.content.flatMap((child) => withoutPages(child) ?? []);
  return node.copy(Fragment.from(inside.length ? inside : node.type.schema.nodes.paragraph.create()));
}

export function duplicate(editor: Editor, { node, pos }: Target) {
  const copy = withoutPages(node);
  if (!copy) return;
  const tr = editor.state.tr.insert(pos + node.nodeSize, copy);
  tr.setSelection(Selection.near(tr.doc.resolve(pos + node.nodeSize + 1)));
  editor.view.dispatch(tr.scrollIntoView());
}

export function remove(editor: Editor, { node, pos }: Target) {
  const tr = editor.state.tr.deleteRange(pos, pos + node.nodeSize);
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size)), -1));
  editor.view.dispatch(tr);
}

/** Which attribute of a block is its color, if it takes one. */
export const paintOf = ({ type, firstChild }: PMNode): { attribute: "color" | "bg"; inside: boolean } | null =>
  type.name === "callout"
    ? { attribute: "color", inside: false }
    : ["paragraph", "heading", "blockquote"].includes(type.name)
      ? { attribute: "bg", inside: false }
      : ITEMS.has(type.name) && firstChild ? { attribute: "bg", inside: true } : null;

export const colorOf = (node: PMNode): Color | null => {
  const paint = paintOf(node);
  return paint ? (paint.inside ? node.firstChild! : node).attrs[paint.attribute] : null;
};

export function paint(editor: Editor, { node, pos }: Target, color: Color | null) {
  const how = paintOf(node);
  if (!how) return;
  editor.view.dispatch(editor.state.tr.setNodeAttribute(how.inside ? pos + 1 : pos, how.attribute, color));
}

/** Takes the blocks of some pages away, and puts others where `after` says. */
export function movePages(editor: Editor, gone: string[], added: { id: string; after?: string }[]) {
  const { tr, schema } = editor.state;
  const find = (id: string | undefined) => {
    let found = -1;
    tr.doc.descendants((node, pos) => {
      if (node.type.name === "pageBlock" && node.attrs.id === id) found = pos;
      return found < 0;
    });
    return found;
  };
  for (const id of gone) {
    const pos = find(id);
    if (pos >= 0) tr.delete(pos, pos + 1);
  }
  for (const { id, after } of added) {
    if (find(id) >= 0) continue;
    const before = after ? find(after) : -1;
    const { lastChild, content } = tr.doc;
    const end = isEmptyText(lastChild) ? content.size - lastChild!.nodeSize : content.size;
    tr.insert(before >= 0 ? before + 1 : end, schema.nodes.pageBlock.create({ id }));
  }
  // It is not something the person wrote, for Undo to take back.
  if (tr.docChanged) editor.view.dispatch(tr.setMeta("addToHistory", false).setMeta(FROM_TREE, true));
}
export const FROM_TREE = "pages-from-tree";

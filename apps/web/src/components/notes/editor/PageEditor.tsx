"use client";

import { insertPoint } from "@tiptap/pm/transform";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Selection, type Transaction } from "@tiptap/pm/state";
import {
  EditorContent, useEditor, useEditorState, type Editor, type JSONContent,
} from "@tiptap/react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";

import { Sheet } from "@/components/ui/Sheet";
import {
  asPlainText, isKnown, isWebAddress, pagesIn, type Block, type Doc,
} from "@/lib/notes/document";
import { fold, named, noteName } from "@/lib/notes/notes";
import { pushToast } from "@/lib/toast";
import { useMediaQuery } from "@/lib/useMediaQuery";

import { ActionMenu, DockedMenu, Suggestions, SUGGESTIONS, type Action, type Menu } from "../ActionMenu";
import { IconPicker } from "../IconPicker";
import { PageIcon } from "../PageIcon";

import { addable, blockMenu, highlights, turnInto } from "./actions";
import { KeyboardBar, SelectionBar } from "./Bars";
import { addAfter, addPage, FROM_TREE, move, movePages, targetOf, type Target } from "./blocks";
import { CalloutIconContext, PagesContext, type Pages } from "./context";
import { pageExtensions } from "./extensions";
import { LinkForm } from "./LinkForm";
import { suggesting, type Suggested, type Trigger } from "./suggesting";
import { views } from "./views";

// Only a mouse uses it, and it is not small.
const DragHandle = dynamic(() => import("./DragHandle"), { ssr: false });

const PAGES_SHOWN = 8;

export interface EditorHandle {
  read: () => Doc;
  /** At the beginning, after writing `first` there. */
  focus: (first?: string) => void;
  movePages: (gone: string[], added: string[], like: Doc) => void;
}

interface Props {
  initial: Doc;
  pages: Pages;
  /** `canonical` is how the editor would write `initial` back. */
  onReady: (handle: EditorHandle, canonical: Doc, readOnly: boolean) => void;
  onChange: () => void;
}

/**
 * With the empty line that the editor always leaves at the end. Added by
 * itself, at the first touch, it would pass for something that was written.
 */
function withRoom(doc: Doc): JSONContent {
  const content = (doc.content ?? []) as Block[];
  return (content.at(-1)?.type === "paragraph"
    ? doc
    : { ...doc, content: [...content, { type: "paragraph" }] }) as JSONContent;
}

/** All that `source` says is also in `kept`, which may say more. */
function holds(kept: unknown, source: unknown): boolean {
  if (Array.isArray(source)) {
    return Array.isArray(kept) && kept.length === source.length &&
      source.every((one, at) =>
        // The editor has its own order for the marks of a word.
        holds(one?.text === undefined && one?.type ? (kept.find((other) => other.type === one.type && holds(other, one)) ?? kept[at]) : kept[at], one));
  }
  if (typeof source !== "object" || source === null) return source === kept;
  return typeof kept === "object" && kept !== null &&
    Object.entries(source).every(([key, value]) => holds((kept as Record<string, unknown>)[key] ?? null, value));
}

/** The document, if it can be written back without losing anything. */
function opened(editor: Editor, initial: Doc): JSONContent | null {
  if (!isKnown(initial)) return null;
  try {
    const node = editor.schema.nodeFromJSON(withRoom(initial));
    node.check();
    return holds(node.toJSON(), withRoom(initial)) ? node.toJSON() : null;
  } catch {
    return null;
  }
}

function openLink(target: EventTarget | null): boolean {
  const href = target instanceof Element ? target.closest("a")?.getAttribute("href") : null;
  if (!href || !isWebAddress(href)) return false;
  window.open(href, "_blank", "noopener,noreferrer");
  return true;
}

/** True when there was nothing else in it. What is not text stays out, and it is said. */
function leftOut(data: DataTransfer | null): boolean {
  const html = data?.getData("text/html") ?? "";
  const files = (data?.files.length ?? 0) > 0;
  if (!files && !/<(?:img|picture|video|audio|iframe|object|embed|svg)\b/i.test(html)) return false;
  pushToast({
    message: "Las imágenes y los archivos no se pueden guardar en una página. El texto sí.",
    key: "notes-paste",
  });
  return files && !html && !data?.getData("text/plain");
}

const pageBlocks = (doc: PMNode) => {
  const found = new Map<string, number>();
  doc.descendants((node, pos) => {
    if (node.type.name === "pageBlock") found.set(node.attrs.id, pos);
    return !node.isTextblock;
  });
  return found;
};

/** What the editor, made once, asks the screen, which is drawn many times. */
class Desk {
  pages: Pages;
  onChange: () => void;
  triggers: Trigger[] = [];
  onKey: (event: KeyboardEvent) => boolean = () => false;
  options: () => void = () => undefined;
  link: () => boolean = () => false;
  /** Blocks that were taken away, and where they would go back. */
  removed = new Map<string, number>();
  /** Pages that were here can come back, also from the trash. What was moved away cannot. */
  inside: Set<string>;
  /** All the ones it names. Some may not exist any more. */
  named: Set<string>;

  constructor({ initial, pages, onChange }: Props) {
    this.pages = pages;
    this.onChange = onChange;
    this.inside = new Set(pagesIn(initial));
    this.named = new Set(JSON.stringify(initial).match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g) ?? []);
  }

  set(now: Partial<Pick<Desk, "pages" | "onChange" | "triggers" | "onKey" | "options" | "link">>) {
    Object.assign(this, now);
  }

  bringBack(editor: Editor, ids: string[]) {
    if (editor.isDestroyed) return false;
    const { tr, schema, doc } = editor.state;
    const type = schema.nodes.pageBlock;
    const there = pageBlocks(doc);
    for (const id of ids) {
      if (there.has(id)) continue;
      const at = Math.min(this.removed.get(id) ?? doc.content.size, tr.doc.content.size);
      tr.insert(insertPoint(tr.doc, at, type) ?? tr.doc.content.size, type.create({ id }));
    }
    editor.view.dispatch(tr);
    return true;
  }

  changed(editor: Editor, transaction: Transaction, appended: Transaction[]) {
    const before = pageBlocks(transaction.before);
    const after = pageBlocks(editor.state.doc);
    const through = (pos: number) => [transaction, ...appended].reduce((at, tr) => tr.mapping.map(at), pos);
    for (const [id, pos] of this.removed) {
      if (after.has(id)) this.removed.delete(id);
      else this.removed.set(id, through(pos));
    }
    if (!transaction.getMeta(FROM_TREE)) {
      const gone = [...before.keys()].filter((id) => !after.has(id));
      for (const id of gone) this.removed.set(id, through(before.get(id)!));
      if (gone.length) this.pages.onRemoved(gone, () => this.bringBack(editor, gone));
    }
    this.onChange();
  }
}

/** The text of a page. The editor comes with it, so it only loads once a page is open. */
export default function PageEditor(props: Props) {
  const { initial, pages, onChange } = props;
  const [desk] = useState(() => new Desk(props));
  useEffect(() => desk.set({ pages, onChange }), [desk, pages, onChange]);
  const [suggested, setSuggested] = useState<Suggested | null>(null);
  const [marked, setMarked] = useState(0);
  const [readOnly, setReadOnly] = useState(false);

  const [extensions] = useState(() => [
    ...pageExtensions(
      {
        isInside: (id) => desk.inside.has(id),
        isPage: (id) => desk.named.has(id) || desk.pages.isPage(id),
        tooDeep: () =>
          void pushToast({ message: "No caben más niveles uno dentro de otro.", key: "notes-deep" }),
      },
      views,
    ),
    suggesting(
      () => desk.triggers,
      (now) => {
        setSuggested(now);
        setMarked(0);
      },
      (event) => desk.onKey(event),
    ),
  ]);

  const editor: Editor | null = useEditor({
    extensions,
    // Made while drawing, a slow phone gets it already destroyed: the library
    // gives it 1 ms to reach the screen.
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    onBeforeCreate: ({ editor: made }) => {
      const content = opened(made, initial);
      made.options.content = content ?? (asPlainText(initial) as JSONContent);
      if (!content) {
        made.options.editable = false;
        setReadOnly(true);
      }
    },
    onUpdate: ({ editor: now, transaction, appendedTransactions }) =>
      desk.changed(now, transaction, appendedTransactions),
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Texto de la página",
        "aria-placeholder": "Escribe, o usa / para agregar",
        class: "note-doc",
      },
      handleClick: (_view, _at, event) => openLink(event.target),
      handlePaste: (_view, event) => leftOut(event.clipboardData),
      handleDrop: (_view, event, _slice, moved) => !moved && leftOut(event.dataTransfer),
      handleKeyDown(_view, event) {
        if (!editor || !(event.ctrlKey || event.metaKey)) return false;
        const arrow = { ArrowUp: -1, ArrowDown: 1 }[event.key] as 1 | -1 | undefined;
        if (arrow && event.shiftKey) {
          const target = targetOf(editor.state);
          return !!target && (move(editor, target, arrow), true);
        }
        if (event.key === "/") return desk.options(), true;
        if (event.key.toLowerCase() === "k" && !event.shiftKey && desk.link()) {
          // Without anything to link, it is the search of Notas.
          event.stopPropagation();
          return true;
        }
        return false;
      },
    },
  });
  if (!editor) return null;
  return (
    <PagesContext.Provider value={props.pages}>
      <Writing
        {...props}
        editor={editor}
        readOnly={readOnly}
        desk={desk}
        suggested={suggested}
        marked={marked}
        setMarked={setMarked}
      />
    </PagesContext.Provider>
  );
}

type Open =
  | { show: "link" }
  | { show: "icon"; pos: number };

function Writing({
  editor, initial, pages, onReady, readOnly, desk, suggested, marked, setMarked,
}: Props & {
  editor: Editor;
  readOnly: boolean;
  desk: Desk;
  suggested: Suggested | null;
  marked: number;
  setMarked: (at: number) => void;
}) {
  const touch = useMediaQuery("(max-width: 767px), (pointer: coarse)", false);
  const mouse = useMediaQuery("(hover: hover) and (pointer: fine)", false);
  const [menu, setMenu] = useState<{ menu: Menu; anchor: DOMRect | null } | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [lastOpen, setLastOpen] = useState<Open | null>(null);
  if (open && open !== lastOpen) setLastOpen(open);
  const { focused, selected } = useEditorState({
    editor,
    selector: ({ editor: now }) => ({
      focused: now.isFocused,
      selected: !now.state.selection.empty && !("node" in now.state.selection) && !now.isActive("codeBlock"),
    }),
  });

  useEffect(() => {
    onReady(
      {
        read: () => (readOnly ? initial : (editor.getJSON() as Doc)),
        focus: (first) => {
          // Within the same key press, so no letter that follows is lost.
          if (first) {
            editor.view.dispatch(editor.state.tr.insertText(first, Selection.atStart(editor.state.doc).from));
            editor.commands.setTextSelection(Selection.atStart(editor.state.doc).from + first.length);
            return editor.view.focus();
          }
          editor.commands.setTextSelection(0);
          editor.view.focus();
        },
        movePages(gone, added, like) {
          for (const id of gone) desk.inside.delete(id);
          for (const id of added) desk.inside.add(id);
          const order = pagesIn(like);
          movePages(editor, gone, added.map((id) => ({ id, after: order[order.indexOf(id) - 1] })));
        },
      },
      readOnly ? initial : (editor.getJSON() as Doc),
      readOnly,
    );
  }, [editor, initial, desk, onReady, readOnly]);

  const writePage = useCallback(() => {
    const id = pages.startInside();
    if (!id) return;
    desk.inside.add(id);
    addPage(editor, id);
    pages.open(id);
  }, [editor, desk, pages]);

  const anchorOf = ({ pos }: Target) => {
    const dom = editor.view.nodeDOM(pos);
    const box = dom instanceof Element ? dom.getBoundingClientRect() : null;
    return box && new DOMRect(box.left, box.top, 0, Math.min(box.height, 32));
  };
  const showOptions = (target = targetOf(editor.state), anchor = target && anchorOf(target)) => {
    if (target) setMenu({ menu: blockMenu(editor, target, (pos) => setOpen({ show: "icon", pos })), anchor });
  };
  const showTurn = () => {
    const target = targetOf(editor.state, true);
    if (target) setMenu({ menu: turnInto(editor, target), anchor: anchorOf(target) });
  };
  const showHighlights = () => {
    const { left, top, bottom } = editor.view.coordsAtPos(editor.state.selection.from);
    setMenu({ menu: highlights(editor), anchor: new DOMRect(left, top, 0, bottom - top) });
  };

  const mentions = (query: string): Action[] =>
    named(pages.tree.notes, query).slice(0, PAGES_SHOWN).map((page) => ({
      label: noteName(page),
      hint: pages.tree.path(page, pages.areas),
      drawing: <PageIcon icon={page.icon} className="text-[1.375rem] text-text-muted" />,
      run: () =>
        void editor.commands.insertContent([
          { type: "pageMention", attrs: { id: page.id } }, { type: "text", text: " " },
        ]),
    }));
  const blocks = (query: string): Action[] => {
    const wanted = fold(query.trim());
    return addable(editor, writePage)
      .filter(({ label, words }) => fold(`${label} ${words}`).includes(wanted))
      .sort((a, b) => Number(!fold(a.label).startsWith(wanted)) - Number(!fold(b.label).startsWith(wanted)));
  };

  useEffect(() => desk.set({
    triggers: [
      { letter: "/", title: "Agregar un bloque", find: blocks },
      { letter: "@", title: "Mencionar una página", find: mentions },
    ],
    options: () => showOptions(),
    link() {
      if (editor.state.selection.empty && !editor.isActive("link")) return false;
      setOpen({ show: "link" });
      return true;
    },
    onKey({ key }) {
      if (!suggested) return false;
      const { length } = suggested.actions;
      if (key === "ArrowDown") setMarked((marked + 1) % length);
      else if (key === "ArrowUp") setMarked((marked + length - 1) % length);
      else if (key === "Enter" || key === "Tab") suggested.pick(marked);
      else return false;
      return true;
    },
  }));

  // The text keeps the focus, so it is the one to say which of them is marked.
  useEffect(() => {
    if (!suggested) return;
    const { dom } = editor.view;
    dom.setAttribute("aria-controls", SUGGESTIONS);
    dom.setAttribute("aria-activedescendant", `${SUGGESTIONS}-${marked}`);
    return () => {
      dom.removeAttribute("aria-controls");
      dom.removeAttribute("aria-activedescendant");
    };
  }, [editor, suggested, marked]);

  const closeOpen = () => {
    setOpen(null);
    // Once the window has given the focus back to where it was.
    setTimeout(() => !editor.isDestroyed && editor.view.focus());
  };
  const list = suggested ? (
    <Suggestions
      title={suggested.title}
      actions={suggested.actions}
      marked={marked}
      anchor={suggested.anchor}
      docked={touch}
      onPick={suggested.pick}
    />
  ) : null;
  const closeMenu = () => setMenu(null);

  return (
    <CalloutIconContext.Provider value={(pos) => setOpen({ show: "icon", pos })}>
      {readOnly ? (
        <p role="status" className="rounded-xl bg-brand-tint px-3.5 py-2.5 text-sm">
          Esta página tiene algo que esta versión de la app no conoce. Aquí solo se puede leer.
          Actualiza la app para escribir en ella.
        </p>
      ) : null}
      <EditorContent editor={editor} className="relative flex flex-1 flex-col" />
      {mouse && !readOnly && !touch ? (
        <DragHandle
          editor={editor}
          locked={menu !== null}
          onAdd={(target) => addAfter(editor, target)}
          onOptions={showOptions}
        />
      ) : null}
      {!touch ? (
        <>
          {list}
          <ActionMenu
            menu={menu?.menu ?? null}
            anchor={menu?.anchor ?? null}
            touch={false}
            onMenu={(next) => setMenu((now) => now && { ...now, menu: next })}
            onClose={closeMenu}
          />
          {focused && selected && !menu && !open && !readOnly ? (
            <SelectionBar editor={editor} onLink={() => setOpen({ show: "link" })} onHighlight={showHighlights} />
          ) : null}
        </>
      ) : focused && !readOnly && !open ? (
        <KeyboardBar
          editor={editor}
          menu={menu ? (
            <DockedMenu
              menu={menu.menu}
              onMenu={(next) => setMenu({ menu: next, anchor: null })}
              onClose={closeMenu}
            />
          ) : list}
          onAdd={() =>
            setMenu({ menu: { title: "Agregar un bloque", actions: addable(editor, writePage) }, anchor: null })}
          onTurn={showTurn}
          onOptions={() => showOptions()}
          onLink={() => setOpen({ show: "link" })}
          onHighlight={showHighlights}
        />
      ) : null}
      <Sheet
        animated
        side
        open={open !== null}
        onClose={closeOpen}
        title={lastOpen?.show === "icon" ? "Icono del destacado" : "Enlace"}
      >
        {lastOpen?.show === "icon" ? (
          <IconPicker
            icon={(editor.state.doc.nodeAt(lastOpen.pos)?.attrs.icon as string | undefined) ?? null}
            onPick={(icon) => {
              const { doc, tr } = editor.state;
              if (doc.nodeAt(lastOpen.pos)?.type.name === "callout") {
                editor.view.dispatch(tr.setNodeAttribute(lastOpen.pos, "icon", icon ?? "lightbulb"));
              }
              closeOpen();
            }}
          />
        ) : lastOpen ? (
          <LinkForm editor={editor} onDone={closeOpen} />
        ) : null}
      </Sheet>
    </CalloutIconContext.Provider>
  );
}


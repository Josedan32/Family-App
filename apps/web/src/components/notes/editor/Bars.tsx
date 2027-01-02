"use client";

import { type Editor, useEditorState } from "@tiptap/react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import {
  IconCheckSquare, IconDotsThree, IconIndent, IconKeyboard, IconPlus, IconTextAa, IconUndo,
} from "@/components/ui/Icons";

import { usePlaced } from "../ActionMenu";

import { MARKS } from "./actions";
import { KINDS, start, targetOf } from "./blocks";

const BUTTON =
  "flex items-center justify-center rounded-[10px] text-text active:bg-surface-sunken aria-pressed:bg-brand-tint aria-pressed:text-brand disabled:opacity-35";

/** The ones of the text. The link and the color ask something first. */
function Marks({
  editor, size, onLink, onHighlight,
}: { editor: Editor; size: string; onLink: () => void; onHighlight: () => void }) {
  const on = useEditorState({
    editor,
    selector: ({ editor: now }) => MARKS.map(({ name }) => now.isActive(name)),
  });
  return MARKS.map(({ name, label, Icon, run }, at) => (
    <button
      key={name}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={on[at]}
      onClick={() => (run ? run(editor) : name === "link" ? onLink() : onHighlight())}
      className={`${BUTTON} ${size}`}
    >
      <Icon />
    </button>
  ));
}

interface BarProps {
  editor: Editor;
  onLink: () => void;
  onHighlight: () => void;
}

/** Where the selected text is now, if it is on the screen. */
function selectedAt({ view, state }: Editor): DOMRect {
  const { from, to } = state.selection;
  const first = view.coordsAtPos(from);
  const last = view.coordsAtPos(to, -1);
  return new DOMRect(first.left, first.top, 0, last.bottom - first.top);
}

/** Over what is selected with the mouse or the keyboard. */
export function SelectionBar({ editor, onLink, onHighlight }: BarProps) {
  const [anchor, setAnchor] = useState(() => selectedAt(editor));
  const range = useEditorState({
    editor,
    selector: ({ editor: now }) => `${now.state.selection.from}:${now.state.selection.to}:${now.state.doc.content.size}`,
  });
  useEffect(() => {
    const place = () => !editor.isDestroyed && setAnchor(selectedAt(editor));
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [editor, range]);
  const ref = usePlaced(anchor, null, true);
  return createPortal(
    <div
      ref={ref}
      role="toolbar"
      aria-label="Formato del texto"
      onMouseDown={(event) => event.preventDefault()}
      className="note-bubble"
    >
      <Marks editor={editor} size="h-9 w-9 text-lg" onLink={onLink} onHighlight={onHighlight} />
    </div>,
    document.body.querySelector("[data-space=personal]") ?? document.body,
  );
}

/** How far the keyboard of a phone covers the page, which the page is not told. */
function useKeyboard(): number {
  const [covered, setCovered] = useState(0);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const measure = () =>
      // Zoomed in, the distance is not the keyboard's.
      setCovered(view.scale > 1.01 ? 0 : Math.max(0, window.innerHeight - view.height - view.offsetTop));
    measure();
    view.addEventListener("resize", measure);
    view.addEventListener("scroll", measure);
    return () => {
      view.removeEventListener("resize", measure);
      view.removeEventListener("scroll", measure);
    };
  }, []);
  return covered;
}

const itemOf = (editor: Editor) => (editor.isActive("taskItem") ? "taskItem" : "listItem");

/** Over the keyboard of a phone, with the menus it opens above it. */
export function KeyboardBar({
  editor, menu, onAdd, onTurn, onOptions, onLink, onHighlight,
}: BarProps & {
  menu: React.ReactNode;
  onAdd: () => void;
  onTurn: () => void;
  onOptions: () => void;
}) {
  const covered = useKeyboard();
  const { selected, canIndent, canUndo, boxes } = useEditorState({
    editor,
    selector: ({ editor: now }) => ({
      selected: !now.state.selection.empty && !("node" in now.state.selection),
      canIndent: now.can().sinkListItem(itemOf(now)),
      canUndo: now.can().undo(),
      boxes: now.isActive("taskList"),
    }),
  });
  const tools = [
    { label: "Agregar un bloque", Icon: IconPlus, act: onAdd },
    { label: "Tipo de bloque", Icon: IconTextAa, act: onTurn },
    {
      label: KINDS.boxes.label, Icon: IconCheckSquare, pressed: boxes,
      act: () => (boxes ? editor.chain().focus().toggleTaskList().run() : start(editor, "boxes")),
    },
    {
      label: "Más adentro", Icon: IconIndent, off: !canIndent,
      act: () => editor.chain().focus().sinkListItem(itemOf(editor)).run(),
    },
    { label: "Opciones del bloque", Icon: IconDotsThree, act: onOptions, off: !targetOf(editor.state) },
    { label: "Deshacer", Icon: IconUndo, off: !canUndo, act: () => editor.chain().focus().undo().run() },
    { label: "Cerrar el teclado", Icon: IconKeyboard, act: () => editor.commands.blur() },
  ];
  return (
    <div
      data-writing
      // The text keeps the focus, and a phone its keyboard.
      onMouseDown={(event) => event.preventDefault()}
      style={{ "--keyboard": `${covered}px` } as React.CSSProperties}
      className="note-tools"
    >
      {menu}
      <div role="toolbar" aria-label="Formato" className="flex gap-1">
        {selected ? (
          <Marks editor={editor} size="h-11 flex-1 text-[1.375rem]" onLink={onLink} onHighlight={onHighlight} />
        ) : (
          tools.map(({ label, Icon, act, off, pressed }) => (
            <button
              key={label}
              type="button"
              aria-label={label}
              aria-pressed={pressed}
              disabled={off}
              onClick={act}
              className={`${BUTTON} h-11 flex-1 text-[1.375rem]`}
            >
              <Icon />
            </button>
          ))
        )}
      </div>
    </div>
  );
}

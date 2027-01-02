"use client";

import type { Editor } from "@tiptap/core";
import { DragHandlePlugin, normalizeNestedOptions } from "@tiptap/extension-drag-handle";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { IconDotsSix, IconPlus } from "@/components/ui/Icons";

import type { Target } from "./blocks";

const KEY = "note-handle";
const OUT = 1_000;

/** Left of the block under the mouse: adds one after it, drags it and opens its options. */
export default function DragHandle({
  editor,
  locked,
  onAdd,
  onOptions,
}: {
  editor: Editor;
  /** A menu of it is open, and the mouse moves over other blocks. */
  locked: boolean;
  onAdd: (target: Target) => void;
  onOptions: (target: Target, anchor: DOMRect) => void;
}) {
  const [element] = useState(() => {
    const made = document.createElement("div");
    made.className = "note-handle";
    // Until the mouse is over a block there is none to hold.
    made.style.visibility = "hidden";
    return made;
  });
  const target = useRef<Target | null>(null);

  useEffect(() => {
    const { plugin, unbind } = DragHandlePlugin({
      editor,
      element,
      pluginKey: KEY,
      computePositionConfig: { placement: "left-start", strategy: "absolute" },
      onNodeChange: ({ node, pos }) => void (target.current = node && pos >= 0 ? { node, pos } : null),
      nestedOptions: normalizeNestedOptions({
        edgeDetection: "left",
        rules: [{
          id: "whole",
          evaluate: ({ node, $pos, depth }) => {
            if (["detailsSummary", "detailsContent"].includes(node.type.name)) return OUT;
            for (let above = Math.min(depth - 1, $pos.depth); above > 0; above--) {
              if ($pos.node(above).type.name === "table") return OUT;
            }
            return 0;
          },
        }],
      }),
    });
    editor.registerPlugin(plugin);
    return () => {
      unbind();
      if (!editor.isDestroyed) editor.unregisterPlugin(KEY);
    };
  }, [editor, element]);

  useEffect(() => {
    if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta("lockDragHandle", locked));
  }, [editor, locked]);

  return createPortal(
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Agregar un bloque"
        title="Agregar un bloque"
        onClick={() => target.current && onAdd(target.current)}
      >
        <IconPlus />
      </button>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Opciones del bloque"
        title="Arrastra para mover. Clic para ver opciones (Ctrl + /)"
        className="cursor-grab"
        onClick={(event) =>
          target.current && onOptions(target.current, event.currentTarget.getBoundingClientRect())}
      >
        <IconDotsSix />
      </button>
    </>,
    element,
  );
}

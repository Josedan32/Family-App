import type { Editor } from "@tiptap/core";

import {
  IconArrowDown, IconArrowUp, IconCode, IconColumns, IconConvert, IconCopy, IconFilePlus,
  IconHighlighter, IconIndent, IconLightbulb, IconLink, IconMinus, IconOutdent, IconRows, IconTextStrike, IconTable, IconTextB,
  IconTextItalic, IconTextUnderline, IconTrash, type IconComponent,
} from "@/components/ui/Icons";
import { COLORS, type Color } from "@/lib/notes/document";

import type { Action, Menu } from "../ActionMenu";

import {
  addLine, addTable, canMove, colorOf, convert, duplicate, KINDS, move, paint, paintOf, remove, start,
  stillThere, type Kind, type Target,
} from "./blocks";

const COLOR_NAMES: Record<Color, string> = {
  gray: "Gris", yellow: "Amarillo", green: "Verde", blue: "Azul", purple: "Morado", pink: "Rosa",
};

const kinds = Object.entries(KINDS) as [Kind, (typeof KINDS)[Kind]][];

/** All that can be added, with the words that also find it. */
export function addable(editor: Editor, addPage: () => void): (Action & { words: string })[] {
  const more = [
    { label: "Página adentro", hint: "Una página dentro de esta", words: "pagina nueva subpagina", Icon: IconFilePlus, run: addPage },
    ...(editor.isActive("table") ? [] : [
      { label: "Tabla", hint: "Filas y columnas", words: "table cuadro", Icon: IconTable, run: () => addTable(editor) },
    ]),
    { label: "Línea", hint: "Separa dos partes", words: "divisor separador", Icon: IconMinus, run: () => addLine(editor) },
  ];
  return [
    ...kinds.map(([kind, one]) => ({ ...one, group: "Básicos", run: () => start(editor, kind) })),
    ...more.map((one) => ({ ...one, group: "Más" })),
  ];
}

const colors = (title: string, now: Color | null, none: boolean, run: (color: Color | null) => void): Menu => ({
  title,
  actions: [
    ...(none ? [{ label: "Sin color", swatch: null, current: now === null, run: () => run(null) }] : []),
    ...COLORS.map((color) => ({
      label: COLOR_NAMES[color], swatch: color, current: color === now, run: () => run(color),
    })),
  ],
});

export const highlights = (editor: Editor): Menu =>
  colors("Resaltar", editor.getAttributes("highlight").color ?? null, true, (color) =>
    color
      ? editor.chain().focus().setHighlight({ color }).run()
      : editor.chain().focus().extendMarkRange("highlight").unsetHighlight().run());

const CONVERTIBLE = new Set([
  "paragraph", "heading", "blockquote", "callout", "details", "codeBlock", "listItem", "taskItem",
]);

export const canConvert = ({ node }: Target) => CONVERTIBLE.has(node.type.name);

export const turnInto = (editor: Editor, target: Target): Menu => ({
  title: "Convertir en",
  actions: kinds.map(([kind, { label, hint, Icon }]) => ({
    label, hint, Icon,
    run() {
      const now = stillThere(editor.state, target);
      if (now) convert(editor, now, kind);
      editor.view.focus();
    },
  })),
});

/** What can be done with a block. */
export function blockMenu(editor: Editor, target: Target, pickIcon: (pos: number) => void): Menu {
  const { node, pos } = target;
  const kind = node.type.name;
  const on = (act: (now: Target) => void) => () => {
    const now = stillThere(editor.state, target);
    if (now) act(now);
    editor.view.focus();
  };
  const { selection } = editor.state;
  const inTable = kind === "table" && selection.from > pos && selection.to < pos + node.nodeSize;
  const table = (label: string, Icon: IconComponent, run: () => boolean): Action =>
    ({ group: "Tabla", label, Icon, run: on(() => void run()) });
  const chain = () => editor.chain().focus(inTable ? undefined : pos + node.nodeSize - 4);
  return {
    title: "Opciones del bloque",
    actions: [
      ...(canConvert(target)
        ? [{ group: "Bloque", label: "Convertir en", Icon: IconConvert, next: () => turnInto(editor, target) }]
        : []),
      ...(paintOf(node)
        ? [{
            group: "Bloque", label: "Color", Icon: IconHighlighter,
            next: () => colors("Color", colorOf(node), kind !== "callout", (color) => on((now) => paint(editor, now, color))()),
          }]
        : []),
      ...(kind === "callout"
        ? [{ group: "Bloque", label: "Icono", Icon: IconLightbulb, run: () => pickIcon(pos) }]
        : []),
      ...(kind === "table"
        ? [
            ...(inTable
              ? [{
                  group: "Tabla", label: "Color de la fila", Icon: IconHighlighter,
                  next: () => colors("Color de la fila", editor.getAttributes("tableRow").bg ?? null, true, (bg) =>
                    void editor.chain().focus().updateAttributes("tableRow", { bg }).run()),
                }]
              : []),
            table("Agregar fila", IconRows, () => chain().addRowAfter().run()),
            table("Agregar columna", IconColumns, () => chain().addColumnAfter().run()),
            ...(inTable
              ? [
                  table("Quitar fila", IconRows, () => editor.chain().deleteRow().run()),
                  table("Quitar columna", IconColumns, () => editor.chain().deleteColumn().run()),
                ]
              : []),
          ]
        : []),
      ...(canMove(editor.state, target, -1)
        ? [{ group: "Mover", label: "Subir", Icon: IconArrowUp, run: on((now) => void move(editor, now, -1)) }]
        : []),
      ...(canMove(editor.state, target, 1)
        ? [{ group: "Mover", label: "Bajar", Icon: IconArrowDown, run: on((now) => void move(editor, now, 1)) }]
        : []),
      ...(kind === "listItem" || kind === "taskItem"
        ? ([["Más adentro", IconIndent, "sinkListItem"], ["Más afuera", IconOutdent, "liftListItem"]] as const)
            .filter(([, , command]) => editor.can().chain().setTextSelection(pos + 2)[command](kind).run())
            .map(([label, Icon, command]) => ({
              group: "Mover", label, Icon,
              run: () => void editor.chain().focus(pos + 2)[command](kind).run(),
            }))
        : []),
      ...(kind === "pageBlock"
        ? []
        : [{ group: "Mover", label: "Duplicar", Icon: IconCopy, run: on((now) => duplicate(editor, now)) }]),
      { group: "Mover", label: "Borrar", Icon: IconTrash, danger: true, run: on((now) => remove(editor, now)) },
    ],
  };
}

export const MARKS: { name: string; label: string; Icon: IconComponent; run?: (editor: Editor) => void }[] = [
  { name: "bold", label: "Negrita", Icon: IconTextB, run: (editor) => void editor.chain().focus().toggleBold().run() },
  { name: "italic", label: "Cursiva", Icon: IconTextItalic, run: (editor) => void editor.chain().focus().toggleItalic().run() },
  { name: "underline", label: "Subrayado", Icon: IconTextUnderline, run: (editor) => void editor.chain().focus().toggleUnderline().run() },
  { name: "strike", label: "Tachado", Icon: IconTextStrike, run: (editor) => void editor.chain().focus().toggleStrike().run() },
  { name: "code", label: "Código", Icon: IconCode, run: (editor) => void editor.chain().focus().toggleCode().run() },
  { name: "link", label: "Enlace", Icon: IconLink },
  { name: "highlight", label: "Resaltar", Icon: IconHighlighter },
];

"use client";

import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from "@tiptap/react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/Button";
import {
  IconLink, IconListBullets, IconListChecks, IconTextB, IconTextH,
} from "@/components/ui/Icons";
import { Input } from "@/components/ui/Input";
import { Sheet } from "@/components/ui/Sheet";
import { extensions, isWebAddress, readMarkdown, writeMarkdown } from "@/lib/notes/markdown";

/** Text that only makes sense as Markdown: a heading, a list, a quote or a block of code. */
const LOOKS_WRITTEN = /^(?:#{1,6} |\s*[-*+] |\s*\d{1,9}[.)] |> |```)/m;

function pasteMarkdown(editor: Editor, data: DataTransfer | null): boolean {
  const text = data?.getData("text/plain") ?? "";
  // With a format of its own, the editor keeps of it what a note can hold.
  if (data?.getData("text/html") || editor.isActive("codeBlock") || !LOOKS_WRITTEN.test(text)) {
    return false;
  }
  return editor.commands.insertContent(readMarkdown(editor, text).content ?? []);
}

/**
 * With the empty line that the editor always leaves after a list. Added by
 * itself, at the first touch, it would pass for something that was written.
 */
function withRoom(doc: JSONContent): JSONContent {
  const content = doc.content ?? [];
  return content.at(-1)?.type === "paragraph"
    ? doc
    : { ...doc, content: [...content, { type: "paragraph" }] };
}

function openLink(target: EventTarget | null): boolean {
  const href = target instanceof Element ? target.closest("a")?.getAttribute("href") : null;
  if (!href || !isWebAddress(href)) return false;
  window.open(href, "_blank", "noopener,noreferrer");
  return true;
}

function LinkForm({ editor, onDone }: { editor: Editor; onDone: () => void }) {
  const [current] = useState(() => ({
    href: (editor.getAttributes("link").href as string | undefined) ?? "",
    empty: editor.state.selection.empty,
  }));
  const [address, setAddress] = useState(current.href);
  const [text, setText] = useState("");
  const [checked, setChecked] = useState(false);
  const href = address.trim();

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        // It is drawn over the note, and its own form would hear it too.
        event.stopPropagation();
        setChecked(true);
        if (!isWebAddress(href)) return;
        onDone();
        if (current.href || !current.empty) {
          editor.chain().extendMarkRange("link").setLink({ href }).run();
          return;
        }
        editor.chain().insertContent([
          { type: "text", text: text.trim() || href, marks: [{ type: "link", attrs: { href } }] },
          { type: "text", text: " " },
        ]).run();
      }}
      className="flex flex-col gap-4"
    >
      <Input
        label="Dirección"
        type="url"
        inputMode="url"
        autoComplete="off"
        placeholder="https://"
        value={address}
        onChange={(event) => setAddress(event.target.value)}
        error={
          checked && !isWebAddress(href)
            ? "Escribe una dirección que empiece por https://"
            : undefined
        }
      />
      {current.empty && !current.href ? (
        <Input
          label="Texto"
          placeholder="Opcional"
          autoComplete="off"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      ) : null}
      <div className="sticky -bottom-4 z-10 -mx-4 flex gap-2 border-t border-border bg-bg px-4 py-3">
        {current.href ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              onDone();
              editor.chain().extendMarkRange("link").unsetLink().run();
            }}
            className="hub-press flex-none !rounded-xl"
          >
            Quitar enlace
          </Button>
        ) : null}
        <Button type="submit" className="hub-press flex-1 !rounded-xl">
          {current.href ? "Guardar" : "Agregar"}
        </Button>
      </div>
    </form>
  );
}

const TOOLS = [
  {
    label: "Título",
    Icon: IconTextH,
    on: (editor: Editor) => editor.isActive("heading"),
    run: (editor: Editor) =>
      editor.isActive("heading")
        ? editor.chain().focus().setParagraph().run()
        : editor.chain().focus().setHeading({ level: 2 }).run(),
  },
  {
    label: "Negrita",
    Icon: IconTextB,
    on: (editor: Editor) => editor.isActive("bold"),
    run: (editor: Editor) => editor.chain().focus().toggleBold().run(),
  },
  {
    label: "Lista",
    Icon: IconListBullets,
    on: (editor: Editor) => editor.isActive("bulletList"),
    run: (editor: Editor) => editor.chain().focus().toggleBulletList().run(),
  },
  {
    label: "Casillas",
    hint: "Casillas. Ctrl + Enter marca la de tu línea",
    Icon: IconListChecks,
    on: (editor: Editor) => editor.isActive("taskList"),
    run: (editor: Editor) => editor.chain().focus().toggleTaskList().run(),
  },
] as const;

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

function FormatBar({
  editor,
  writing,
  onLink,
}: {
  editor: Editor;
  writing: boolean;
  onLink: () => void;
}) {
  const covered = useKeyboard();
  const pressed = useEditorState({
    editor,
    selector: ({ editor: now }) => [...TOOLS.map(({ on }) => on(now)), now.isActive("link")],
  });
  const buttons = [
    ...TOOLS.map(({ label, Icon, run, ...tool }) => ({
      label, Icon, hint: "hint" in tool ? tool.hint : label, act: () => void run(editor),
    })),
    { label: "Enlace", hint: "Enlace", Icon: IconLink, act: onLink },
  ];
  return (
    <div
      role="group"
      aria-label="Formato"
      data-writing={writing || undefined}
      // The text keeps the focus, and a phone its keyboard.
      onMouseDown={(event) => event.preventDefault()}
      style={{ "--keyboard": `${covered}px` } as React.CSSProperties}
      className="note-tools flex gap-1 border-border bg-surface p-1 md:sticky md:top-0 md:z-[2] md:w-fit md:rounded-[14px] md:border"
    >
      {buttons.map(({ label, hint, Icon, act }, at) => (
        <button
          key={label}
          type="button"
          aria-label={label}
          title={hint}
          aria-pressed={pressed[at]}
          onClick={act}
          className="flex h-11 flex-1 items-center justify-center rounded-[10px] text-[1.375rem] text-text active:bg-surface-sunken aria-pressed:bg-brand-tint aria-pressed:text-brand md:w-12 md:flex-none"
        >
          <Icon />
        </button>
      ))}
    </div>
  );
}

export interface BodyHandle {
  read: () => string;
  focus: () => void;
}

interface BodyProps {
  initial: string;
  /** Where the buttons go: over the paper, and not inside it. */
  tools: HTMLElement | null;
  writing: boolean;
  /** `canonical` is how the editor would write `initial` back. */
  onReady: (handle: BodyHandle, canonical: string) => void;
  onChange: () => void;
}

/** The text of a note. The editor comes with it, so it only loads once a note is open. */
export default function NoteBody(props: BodyProps) {
  const { initial, onChange } = props;
  const editor: Editor | null = useEditor({
    extensions,
    // Made while drawing, a slow phone gets it already destroyed: the library
    // gives it 1 ms to reach the screen.
    immediatelyRender: false,
    onBeforeCreate: ({ editor: made }) => {
      made.options.content = withRoom(readMarkdown(made, initial));
    },
    onUpdate: () => onChange(),
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Texto de la nota",
        "aria-placeholder": "Escribe aquí",
        class: "note-doc",
      },
      handleClick: (_view, _at, event) => openLink(event.target),
      handlePaste: (_view, event) => !!editor && pasteMarkdown(editor, event.clipboardData),
    },
  });
  return editor ? <Writing {...props} editor={editor} /> : null;
}

function Writing({ editor, tools, writing, onReady }: BodyProps & { editor: Editor }) {
  const [linking, setLinking] = useState(false);
  const empty = useEditorState({ editor, selector: ({ editor: now }) => now.isEmpty });

  useEffect(() => {
    onReady(
      { read: () => writeMarkdown(editor), focus: () => void editor.commands.focus("start") },
      writeMarkdown(editor),
    );
  }, [editor, onReady]);

  return (
    <>
      {tools
        ? createPortal(
            <FormatBar editor={editor} writing={writing} onLink={() => setLinking(true)} />, tools,
          )
        : null}
      <div className="relative flex max-w-[70ch] flex-1 flex-col">
        {empty ? (
          <span aria-hidden="true" className="pointer-events-none absolute text-base leading-[1.6] text-text-muted">
            Escribe aquí
          </span>
        ) : null}
        <EditorContent editor={editor} className="flex flex-1 flex-col" />
      </div>
      <Sheet
        animated
        side
        open={linking}
        onClose={() => setLinking(false)}
        title={editor.isActive("link") ? "Editar el enlace" : "Agregar un enlace"}
      >
        <LinkForm
          editor={editor}
          onDone={() => {
            setLinking(false);
            // Once the window has given the focus back to where it was.
            setTimeout(() => editor.commands.focus());
          }}
        />
      </Sheet>
    </>
  );
}

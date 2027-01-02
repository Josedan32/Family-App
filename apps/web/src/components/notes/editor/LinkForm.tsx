"use client";

import type { Editor } from "@tiptap/core";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { isWebAddress } from "@/lib/notes/document";

const focusFirst = (form: HTMLFormElement | null) => {
  const field = form?.querySelector("input");
  if (field) setTimeout(() => field.focus());
};

/** Puts a link on what is selected, or writes one where the cursor is. */
export function LinkForm({ editor, onDone }: { editor: Editor; onDone: () => void }) {
  const [current] = useState(() => ({
    href: (editor.getAttributes("link").href as string | undefined) ?? "",
    empty: editor.state.selection.empty,
  }));
  const [address, setAddress] = useState(current.href);
  const [text, setText] = useState("");
  const [checked, setChecked] = useState(false);
  const typed = address.trim();
  // As it is usually said: without the https.
  const href = /^[^\s:/]+\.[^\s:/]+(?:[/?#]\S*)?$/.test(typed) ? `https://${typed}` : typed;

  return (
    <form
      // Once the window has taken the focus to itself.
      ref={focusFirst}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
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
            ? "Escribe una dirección web, como https://ejemplo.com"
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

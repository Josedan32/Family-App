"use client";

import { useRef, useState } from "react";

import { IconPlus } from "@/components/ui/Icons";
import { KINDS, LINES_MAX, linesOf, NAME_MAX, type MemberList } from "@/lib/lists";
import { pushToast } from "@/lib/toast";

/** Enter saves and leaves the cursor there, for the next one. */
export function AddItems({
  list,
  onAdd,
}: {
  list: MemberList;
  onAdd: (names: string[]) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const hint = KINDS[list.kind].add;

  function add(typed: string) {
    const names = linesOf(typed);
    if (!names.length) return;
    if (names.length > LINES_MAX) {
      pushToast({ message: `Pega máximo ${LINES_MAX} líneas a la vez.`, type: "warning" });
      return;
    }
    setText("");
    onAdd(names).catch(() => {
      // Back where it was typed, unless the next one is already there.
      if (names.length === 1) setText((now) => now || typed);
    });
  }

  return (
    <form
      data-tour="lists.add"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        add(text);
        field.current?.focus();
      }}
      className="hub-card flex items-center !rounded-[14px] focus-within:outline focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-brand"
    >
      <button
        type="submit"
        aria-label="Agregar"
        className="hub-press flex h-[3.25rem] w-[3.25rem] flex-none items-center justify-center text-[1.375rem] text-brand"
      >
        <IconPlus />
      </button>
      <input
        ref={field}
        aria-label={hint}
        placeholder={hint}
        autoComplete="off"
        enterKeyHint="enter"
        maxLength={NAME_MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onPaste={(event) => {
          const pasted = event.clipboardData.getData("text");
          // One line is typing: it waits for Enter like any other.
          if (!/[\r\n]/.test(pasted.trim())) return;
          event.preventDefault();
          add(pasted);
        }}
        className="min-h-[3.25rem] min-w-0 flex-1 !border-0 !bg-transparent pr-3.5 text-base outline-none placeholder:text-text-muted"
      />
    </form>
  );
}

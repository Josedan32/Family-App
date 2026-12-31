"use client";

import { useState } from "react";

/** A whole number up to `max`; null for empty and undefined when it is not one. */
export const wholeNumber = (max: number) => (text: string) => {
  const typed = text.trim();
  if (!typed) return null;
  return /^\d+$/.test(typed) && Number(typed) <= max ? Number(typed) : undefined;
};

/** A small number to type in a row. It keeps what is typed, and saves it once it is one. */
export function NumberField({
  label,
  value,
  parse,
  format = String,
  decimal = false,
  onChange,
  onFocus,
  className = "",
}: {
  label: string;
  value: number | null;
  parse: (text: string) => number | null | undefined;
  format?: (value: number) => string;
  decimal?: boolean;
  onChange: (value: number | null) => void;
  onFocus?: () => void;
  className?: string;
}) {
  // Good only for the value it was typed over: the buttons may change it.
  const [draft, setDraft] = useState<{ text: string; value: number | null } | null>(null);
  const typing = draft?.value === value ? draft.text : null;
  const wrong = typing !== null && parse(typing) === undefined;

  return (
    <input
      aria-label={label}
      aria-invalid={wrong || undefined}
      type="text"
      inputMode={decimal ? "decimal" : "numeric"}
      autoComplete="off"
      placeholder="–"
      value={typing ?? (value === null ? "" : format(value))}
      onFocus={(event) => {
        event.target.select();
        onFocus?.();
      }}
      onBlur={() => setDraft(null)}
      onChange={(event) => {
        const text = event.target.value;
        const next = parse(text);
        setDraft({ text, value: next === undefined ? value : next });
        if (next !== undefined && next !== value) onChange(next);
      }}
      className={`tabular min-h-12 w-full min-w-0 rounded-xl border bg-surface px-1 text-center text-base ${
        wrong ? "border-danger" : "border-outline"
      } ${className}`}
    />
  );
}

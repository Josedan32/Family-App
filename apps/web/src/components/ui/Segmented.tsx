"use client";

import { useRef } from "react";

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** One choice out of a few, all of them always visible. */
export function Segmented<Value extends string>({
  label,
  options,
  value,
  onChange,
  compact = false,
}: {
  label: string;
  options: readonly { value: Value; label: string }[];
  /** Null until it is known: nothing is marked, and Tab still gets in. */
  value: Value | null;
  /** With the option pressed, for a change that starts from where it was made. */
  onChange: (value: Value, pressed: HTMLButtonElement) => void;
  /** As wide as its words, and shorter where there is a mouse. */
  compact?: boolean;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: React.KeyboardEvent, index: number) {
    const step = STEP[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    const button = buttons.current[next]!;
    button.focus();
    onChange(options[next].value, button);
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`${compact ? "inline-flex w-fit" : "flex"} max-w-full flex-wrap rounded-xl border border-border bg-surface-sunken p-0.5`}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected || (value === null && index === 0) ? 0 : -1}
            onClick={(event) => onChange(option.value, event.currentTarget)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={`hub-press min-h-[44px] !min-w-fit flex-1 rounded-[10px] px-3 text-sm font-semibold ${
              compact ? "md:min-h-8 md:px-4" : ""
            } ${
              selected ? "bg-surface text-brand shadow-sm" : "text-text-muted"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

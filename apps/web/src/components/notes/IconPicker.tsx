"use client";

import { Button } from "@/components/ui/Button";
import { EMOJI, PAGE_ICONS } from "@/lib/notes/notes";

const CHOICE =
  "hub-press flex min-h-12 items-center justify-center rounded-xl border border-border bg-surface text-[1.375rem] text-text-muted aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-brand-contrast";

/** One of the app's, or an emoji. */
export function IconPicker({
  icon,
  onPick,
  canClear = false,
}: {
  icon: string | null;
  onPick: (icon: string | null) => void;
  canClear?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="Iconos" className="grid grid-cols-6 gap-2">
        {Object.entries(PAGE_ICONS).map(([key, { label, Icon }]) => (
          <button
            key={key}
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={key === icon}
            onClick={() => onPick(key)}
            className={CHOICE}
          >
            <Icon />
          </button>
        ))}
      </div>
      <div>
        <h3 className="mb-2 font-semibold">Emoji</h3>
        <div role="group" aria-label="Emoji" className="grid grid-cols-6 gap-2">
          {EMOJI.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-pressed={emoji === icon}
              onClick={() => onPick(emoji)}
              className={CHOICE}
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>
      {canClear && icon ? (
        <Button type="button" variant="secondary" onClick={() => onPick(null)} className="hub-press !rounded-xl">
          Quitar el icono
        </Button>
      ) : null}
    </div>
  );
}

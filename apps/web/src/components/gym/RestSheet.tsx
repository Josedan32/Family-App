"use client";

import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import { clockText, MAX_REST, REST_OPTIONS } from "@/lib/gym/rest";

import { NumberField, wholeNumber } from "./NumberField";

const MINUTES = wholeNumber(60);
const SECONDS = wholeNumber(59);

/** How long to rest. */
export function RestSheet({
  open, seconds, onClose, onChoose,
}: {
  open: boolean;
  seconds: number;
  onClose: () => void;
  onChoose: (seconds: number) => void;
}) {
  const [other, setOther] = useState({
    minutes: Math.floor(seconds / 60) as number | null, seconds: (seconds % 60) as number | null,
  });
  const typed = (other.minutes ?? 0) * 60 + (other.seconds ?? 0);
  return (
    <Sheet animated open={open} onClose={onClose} title="Descanso">
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-4 gap-2">
          {REST_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={option === seconds}
              onClick={() => onChoose(option)}
              className={`hub-press tabular min-h-12 rounded-xl text-base font-semibold ${
                option === seconds ? "bg-brand text-brand-contrast" : "bg-brand-tint text-brand"
              }`}
            >
              {clockText(option)}
            </button>
          ))}
        </div>
        <fieldset className="flex items-end gap-2">
          <legend className="pb-1 text-sm font-medium text-text-muted">Otro</legend>
          {(["minutes", "seconds"] as const).map((part) => (
            <div key={part} className="flex min-w-0 flex-1 flex-col gap-1">
              <span aria-hidden="true" className="text-xs text-text-muted">
                {part === "minutes" ? "Minutos" : "Segundos"}
              </span>
              <NumberField
                label={part === "minutes" ? "Minutos" : "Segundos"}
                value={other[part]}
                parse={part === "minutes" ? MINUTES : SECONDS}
                onChange={(value) => setOther({ ...other, [part]: value })}
              />
            </div>
          ))}
          <Button
            type="button"
            variant="secondary"
            disabled={typed < 1 || typed > MAX_REST}
            onClick={() => onChoose(typed)}
          >
            Usar {clockText(typed)}
          </Button>
        </fieldset>
        <p className="text-xs text-text-muted">
          Para este ejercicio y solo en este entrenamiento. La rutina no cambia.
        </p>
      </div>
    </Sheet>
  );
}

"use client";

import { IconArrowDown, IconArrowUp, IconChevronRight } from "@/components/ui/Icons";
import { Input } from "@/components/ui/Input";
import { EQUIPMENT_LABEL, WEIGHT_HELP } from "@/lib/gym/exercises";
import {
  lineSummary,
  type DraftLine,
  type LineErrors,
  type LineFields,
} from "@/lib/gym/routineDraft";
import type { WeightUnit } from "@/lib/gym/weight";

const TOOL = "hub-press min-h-11 rounded-full px-4 text-sm font-semibold";

/** One exercise of the routine: a line to read, that unfolds to be changed. */
export function RoutineLineCard({
  line,
  position,
  count,
  unit,
  open,
  errors,
  onToggle,
  onChange,
  onMove,
  onDuplicate,
  onRemove,
}: {
  line: DraftLine;
  position: number;
  count: number;
  unit: WeightUnit;
  open: boolean;
  errors: LineErrors;
  onToggle: () => void;
  onChange: (fields: Partial<LineFields>) => void;
  onMove: (step: 1 | -1) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const goal = line.measure === "time" ? "Segundos" : "Repeticiones";
  const field = (name: keyof LineFields) => ({
    value: line[name],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      onChange({ [name]: event.target.value }),
  });
  const whole = { inputMode: "numeric", autoComplete: "off", className: "w-full" } as const;
  const move = (step: 1 | -1) => ({
    type: "button" as const,
    "data-move": `${line.id}:${step}`,
    disabled: step < 0 ? position === 1 : position === count,
    onClick: () => onMove(step),
    className:
      "hub-press flex h-11 w-11 flex-none items-center justify-center rounded-full text-text-muted disabled:opacity-40",
  });

  return (
    <li className="hub-card p-2">
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="hub-row hub-press flex min-h-[52px] min-w-0 flex-1 items-center gap-2 rounded-xl px-2 py-1 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{line.name}</span>
            <span className="tabular block text-xs text-text-muted">{lineSummary(line, unit)}</span>
          </span>
          <IconChevronRight
            className={`flex-none text-text-muted transition-transform ${open ? "rotate-90" : ""}`}
          />
        </button>
        <button {...move(-1)} aria-label={`Subir ${line.name}`}>
          <IconArrowUp />
        </button>
        <button {...move(1)} aria-label={`Bajar ${line.name}`}>
          <IconArrowDown />
        </button>
      </div>

      {open ? (
        <div className="flex flex-col gap-4 px-2 pb-2 pt-3">
          <div className="grid grid-cols-2 items-start gap-3 lg:grid-cols-4">
            <Input label="Series" {...whole} {...field("sets")} error={errors.sets} />
            <Input label="Al fallo" {...whole} {...field("failureSets")} error={errors.failureSets} helperText="De las últimas series" />
            <Input label={`${goal}, mínimo`} {...whole} {...field("targetMin")} error={errors.target} />
            <Input label={`${goal}, máximo`} {...whole} {...field("targetMax")} />
            <Input label="RIR, mínimo" {...whole} {...field("rirMin")} error={errors.rir} />
            <Input label="RIR, máximo" {...whole} {...field("rirMax")} />
            <Input
              label={`Peso (${unit})`}
              {...whole}
              inputMode="decimal"
              {...field("weight")}
              error={errors.weight}
              helperText={WEIGHT_HELP[line.equipment] ?? EQUIPMENT_LABEL[line.equipment]}
            />
            <Input label="Descanso (seg)" {...whole} {...field("restSeconds")} error={errors.restSeconds} />
          </div>
          <Input label="Nota" maxLength={1000} {...field("note")} />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onDuplicate} className={`${TOOL} bg-brand-tint text-brand`}>
              Duplicar
            </button>
            <button type="button" onClick={onRemove} className={`${TOOL} text-danger`}>
              Quitar
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

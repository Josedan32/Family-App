"use client";

import { useId } from "react";

import { IconArrowDown, IconArrowUp, IconCheck, IconChevronRight, IconPlus } from "@/components/ui/Icons";
import { Input } from "@/components/ui/Input";
import { EQUIPMENT_LABEL, WEIGHT_HELP } from "@/lib/gym/exercises";
import {
  goalField,
  lineSummary,
  MAX_PLANNED,
  readGoal,
  type DraftLine,
  type DraftSet,
  type LineErrors,
  type LineFields,
  type SetErrors,
  type SetFields,
} from "@/lib/gym/routineDraft";
import type { WeightUnit } from "@/lib/gym/weight";

import { LineThumb } from "./ExercisePreviews";
import { SetNumber } from "./SetNumber";

const TOOL = "hub-press min-h-11 rounded-full px-4 text-sm font-semibold";
const COLUMNS = "grid grid-cols-[3.25rem_minmax(0,1fr)_minmax(0,1fr)_3rem] items-center gap-2";

function SetRow({
  set,
  position,
  goal,
  unit,
  errors = {},
  onChange,
  onOptions,
}: {
  set: DraftSet;
  position: number;
  goal: string;
  unit: WeightUnit;
  errors?: SetErrors;
  onChange: (fields: Partial<SetFields>) => void;
  onOptions: () => void;
}) {
  const id = useId();
  const messages = [errors.goal, errors.weight].filter(Boolean);
  const field = (name: "goal" | "weight") => ({
    type: "text",
    inputMode: "decimal" as const,
    autoComplete: "off",
    placeholder: "–",
    value: set[name],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChange({ [name]: event.target.value }),
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? id : undefined,
    className: `tabular min-h-12 w-full min-w-0 rounded-xl border bg-surface px-1 text-center text-base ${
      errors[name] ? "border-danger" : "border-outline"
    }`,
  });
  return (
    <div>
      <div className={COLUMNS}>
        <SetNumber position={position} kind={set.kind} onClick={onOptions} />
        <input
          {...field("goal")}
          aria-label={`${goal}, serie ${position}`}
          onBlur={() => {
            const [low, high] = readGoal(set.goal) ?? [null, null];
            const tidy = goalField(low, high);
            if (tidy && tidy !== set.goal) onChange({ goal: tidy });
          }}
        />
        <input {...field("weight")} aria-label={`Peso (${unit}), serie ${position}`} />
        <button
          type="button"
          aria-label={`Al fallo, serie ${position}`}
          aria-pressed={set.toFailure}
          onClick={() => onChange({ toFailure: !set.toFailure })}
          className={`hub-press flex h-12 items-center justify-center rounded-xl border text-lg ${
            set.toFailure
              ? "border-brand bg-brand text-brand-contrast"
              : "border-outline bg-surface text-transparent"
          }`}
        >
          <IconCheck />
        </button>
      </div>
      {messages.length ? (
        <p id={id} role="alert" className="pt-1 text-xs font-medium text-danger">
          {messages.join(". ")}
        </p>
      ) : null}
    </div>
  );
}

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
  onSet,
  onAddSet,
  onSetOptions,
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
  onSet: (setId: string, fields: Partial<SetFields>) => void;
  onAddSet: () => void;
  onSetOptions: (setId: string) => void;
  onMove: (step: 1 | -1) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const timed = line.measure === "time";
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
        <LineThumb exerciseId={line.exerciseKey ?? line.customExerciseId} />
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
          <div className="flex flex-col gap-2">
            <div aria-hidden="true" className={`${COLUMNS} text-center text-xs text-text-muted`}>
              <span>Serie</span>
              <span>{timed ? "Segundos" : "Reps"}</span>
              <span>Peso ({unit})</span>
              <span>Al fallo</span>
            </div>
            <div role="group" aria-label={`Series de ${line.name}`} className="flex flex-col gap-2">
              {line.sets.map((set, index) => (
                <SetRow
                  key={set.id}
                  set={set}
                  position={index + 1}
                  goal={timed ? "Segundos" : "Repeticiones"}
                  unit={unit}
                  errors={errors.bySet?.[set.id]}
                  onChange={(fields) => onSet(set.id, fields)}
                  onOptions={() => onSetOptions(set.id)}
                />
              ))}
            </div>
            <p className="text-xs text-text-muted">
              {timed ? "Segundos" : "Reps"}: 8-10 o 10. Si tu teclado no tiene guion, usa la coma.
            </p>
            <p className="text-xs text-text-muted">
              {WEIGHT_HELP[line.equipment] ?? EQUIPMENT_LABEL[line.equipment]}
            </p>
            <button
              type="button"
              disabled={line.sets.length >= MAX_PLANNED}
              onClick={onAddSet}
              className={`${TOOL} flex items-center gap-1 self-start bg-brand-tint text-brand disabled:opacity-50`}
            >
              <IconPlus />
              Agregar serie
            </button>
          </div>
          <div className="grid grid-cols-2 items-start gap-3 lg:grid-cols-3">
            <Input label="RIR, mínimo" {...whole} {...field("rirMin")} error={errors.rir} />
            <Input label="RIR, máximo" {...whole} {...field("rirMax")} />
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

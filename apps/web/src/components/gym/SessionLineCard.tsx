"use client";

import { useState } from "react";

import { IconCheck, IconPlus, IconSliders } from "@/components/ui/Icons";
import { platesPerSide, platesText } from "@/lib/gym/plates";
import {
  goalText, MAX_SETS, setsText, setText, type SetKind, type TrainedLine, type TrainedSet,
} from "@/lib/gym/session";
import {
  formatWeight, parseWeight, stepWeight, WEIGHT_STEPS, weightText, type WeightUnit,
} from "@/lib/gym/weight";

import { NumberField, wholeNumber } from "./NumberField";

export const KIND_LABEL: Record<SetKind, string> = {
  warmup: "Calentamiento", working: "Efectiva", drop: "Descendente",
};
/** What takes the place of the number of a set that is not a working one. */
const KIND_MARK: Partial<Record<SetKind, string>> = { warmup: "C", drop: "D" };

/** The most the API takes. */
const amount = wholeNumber(7200);
const rirValue = wholeNumber(10);
const COLUMNS =
  "grid grid-cols-[2.75rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.8fr)_3rem] items-center gap-1.5";
const SOFT_BUTTON =
  "hub-press flex min-h-11 items-center justify-center gap-1 rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand";

type SetFields = Partial<Omit<TrainedSet, "id">>;

function SetRow({
  set, index, unit, timed, current, onFocus, onChange, onOptions,
}: {
  set: TrainedSet;
  index: number;
  unit: WeightUnit;
  timed: boolean;
  current: boolean;
  onFocus: () => void;
  onChange: (fields: SetFields) => void;
  onOptions: () => void;
}) {
  const name = `serie ${index}`;
  return (
    <li className={COLUMNS}>
      <button
        type="button"
        aria-label={`Opciones de la ${name}`}
        onClick={onOptions}
        className={`hub-press tabular min-h-12 rounded-xl text-sm font-semibold underline decoration-dotted underline-offset-4 ${
          current ? "bg-brand-tint text-brand" : "text-text-muted"
        }`}
      >
        {KIND_MARK[set.kind] ?? index}
      </button>
      <NumberField
        decimal
        label={`Peso (${unit}), ${name}`}
        value={set.weight_g}
        parse={(text) => (text.trim() ? (parseWeight(text, unit) ?? undefined) : null)}
        format={(grams) => weightText(grams, unit)}
        onFocus={onFocus}
        onChange={(weight_g) => onChange({ weight_g })}
      />
      <NumberField
        label={`${timed ? "Segundos" : "Repeticiones"}, ${name}`}
        value={timed ? set.seconds : set.reps}
        parse={amount}
        onFocus={onFocus}
        onChange={(value) => onChange(timed ? { seconds: value } : { reps: value })}
      />
      <NumberField
        label={`RIR, ${name}`}
        value={set.rir}
        parse={rirValue}
        onFocus={onFocus}
        onChange={(rir) => onChange({ rir })}
      />
      <button
        type="button"
        aria-label={`Serie ${index} hecha`}
        aria-pressed={set.done}
        onClick={() => onChange({ done: !set.done })}
        className={`hub-press flex min-h-12 items-center justify-center rounded-xl border text-[1.375rem] ${
          set.done
            ? "border-brand bg-brand text-brand-contrast"
            : `bg-surface text-text-muted ${current ? "border-brand" : "border-outline"}`
        }`}
      >
        <IconCheck />
      </button>
    </li>
  );
}

function WeightButtons({
  set, barbell, unit, onChange,
}: {
  set: TrainedSet;
  barbell: boolean;
  unit: WeightUnit;
  onChange: (weight: number) => void;
}) {
  const [small, big] = WEIGHT_STEPS[unit];
  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-4 gap-1.5">
        {[-big, -small, small, big].map((step) => {
          const size = String(Math.abs(step)).replace(".", ",");
          return (
            <button
              key={step}
              type="button"
              aria-label={`${step < 0 ? "Restar" : "Sumar"} ${size} ${unit}`}
              onClick={() => onChange(stepWeight(set.weight_g, step, unit))}
              className="hub-press tabular min-h-11 rounded-xl bg-surface-sunken text-sm font-semibold"
            >
              {step < 0 ? "−" : "+"}
              {size}
            </button>
          );
        })}
      </div>
      {barbell && set.weight_g ? (
        <p className="tabular text-xs text-text-muted">
          Por lado: {platesText(platesPerSide(set.weight_g, unit), unit)}
        </p>
      ) : null}
    </div>
  );
}

function Header({ line, unit, children }: { line: TrainedLine; unit: WeightUnit; children?: React.ReactNode }) {
  const goal = goalText(line);
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-base font-semibold">{line.name}</h2>
        {goal ? <p className="tabular text-sm text-text-muted">{goal}</p> : null}
        {line.last_time?.sets.length ? (
          <p className="tabular text-sm text-text-muted">
            Última vez: {setsText(line.last_time.sets, unit)}
          </p>
        ) : null}
        {line.note ? <p className="break-words text-sm">{line.note}</p> : null}
      </div>
      {children}
    </div>
  );
}

/** One exercise while it is being done, or corrected. */
export function SessionLineCard({
  line, unit, onSet, onAddSet, onResume, onOptions, onSetOptions,
}: {
  line: TrainedLine;
  unit: WeightUnit;
  onSet: (set: TrainedSet, fields: SetFields) => void;
  onAddSet: () => void;
  onResume: () => void;
  onOptions: () => void;
  onSetOptions: (set: TrainedSet) => void;
}) {
  const [touched, setTouched] = useState<string | null>(null);
  // The buttons work on the one being typed, or else on the next one to do.
  const current =
    line.sets.find((set) => set.id === touched) ?? line.sets.find((set) => !set.done);
  const timed = line.measure === "time";

  return (
    <li aria-label={line.name} className="hub-card flex flex-col gap-3 p-3">
      <Header line={line} unit={unit}>
        <button
          type="button"
          aria-label={`Opciones de ${line.name}`}
          onClick={onOptions}
          className="hub-press flex h-11 w-11 flex-none items-center justify-center rounded-full text-lg text-text-muted"
        >
          <IconSliders />
        </button>
      </Header>
      {line.sets.length ? (
        <>
          <div>
            <div aria-hidden="true" className={`${COLUMNS} pb-1 text-center text-xs text-text-muted`}>
              <span>Serie</span>
              <span>{unit}</span>
              <span>{timed ? "Seg" : "Reps"}</span>
              <span>RIR</span>
              <span>Hecha</span>
            </div>
            <ol className="flex flex-col gap-1.5">
              {line.sets.map((set, index) => (
                <SetRow
                  key={set.id}
                  set={set}
                  index={index + 1}
                  unit={unit}
                  timed={timed}
                  current={set.id === current?.id}
                  onFocus={() => setTouched(set.id)}
                  onChange={(fields) => {
                    if ("done" in fields) setTouched(null);
                    onSet(set, fields);
                  }}
                  onOptions={() => onSetOptions(set)}
                />
              ))}
            </ol>
          </div>
          {current && (line.equipment !== "body_only" || current.weight_g !== null) ? (
            <WeightButtons
              set={current}
              barbell={line.equipment === "barbell"}
              unit={unit}
              onChange={(weight_g) => onSet(current, { weight_g })}
            />
          ) : null}
          <button
            type="button"
            disabled={line.sets.length >= MAX_SETS}
            onClick={onAddSet}
            className={`${SOFT_BUTTON} self-start disabled:opacity-50`}
          >
            <IconPlus />
            Agregar serie
          </button>
        </>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-text-muted">Saltado</p>
          <button type="button" onClick={onResume} className={SOFT_BUTTON}>
            Retomar
          </button>
        </div>
      )}
    </li>
  );
}

/** One exercise of a finished session. */
export function DoneLineCard({
  line, unit, oneRepMax,
}: {
  line: TrainedLine;
  unit: WeightUnit;
  oneRepMax: number | null;
}) {
  const done = line.sets.filter((set) => set.done);
  return (
    <li aria-label={line.name} className="hub-card flex flex-col gap-2 p-4">
      <h2 className="break-words text-base font-semibold">{line.name}</h2>
      {done.length ? (
        <ol className="tabular flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {done.map((set) => (
            <li key={set.id} className="flex flex-wrap gap-x-1.5">
              <span>{setText(set, unit)}</span>
              {set.rir === null ? null : <span className="text-text-muted">RIR {set.rir}</span>}
              {set.kind === "working" ? null : (
                <span className="text-text-muted">{KIND_LABEL[set.kind].toLowerCase()}</span>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-text-muted">Saltado</p>
      )}
      {oneRepMax === null ? null : (
        <p className="tabular text-sm text-text-muted">
          1RM estimado: {formatWeight(oneRepMax, unit)}
        </p>
      )}
      {line.note ? <p className="break-words text-sm">{line.note}</p> : null}
    </li>
  );
}

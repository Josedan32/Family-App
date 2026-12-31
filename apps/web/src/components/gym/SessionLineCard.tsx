"use client";

import { useState, useSyncExternalStore } from "react";

import { IconCheck, IconPlus, IconSliders } from "@/components/ui/Icons";
import { platesPerSide, platesText } from "@/lib/gym/plates";
import { KIND_LABEL } from "@/lib/gym/routineDraft";
import {
  goalText, lastSet, MAX_SETS, setGoalText, setsText, setText, type TrainedLine, type TrainedSet,
} from "@/lib/gym/session";
import {
  formatWeight, parseWeight, stepWeight, WEIGHT_STEPS, weightText, type WeightUnit,
} from "@/lib/gym/weight";

import { WithDrawing } from "./ExercisePreviews";
import { NumberField, wholeNumber } from "./NumberField";
import { SetNumber } from "./SetNumber";

/** The most the API takes. */
const amount = wholeNumber(7200);
const SOFT_BUTTON =
  "hub-press flex min-h-11 items-center justify-center gap-1 rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand";

const idOf = (line: TrainedLine) => line.exercise_key ?? line.custom_exercise_id;

type SetFields = Partial<Omit<TrainedSet, "id">>;

function SetRow({
  line, set, position, unit, current, onFocus, onWeightFocus, onChange, onOptions,
}: {
  line: TrainedLine;
  set: TrainedSet;
  position: number;
  unit: WeightUnit;
  current: boolean;
  onFocus: () => void;
  /** With true when what is being typed is the weight. */
  onWeightFocus: (weight: boolean) => void;
  onChange: (fields: SetFields) => void;
  onOptions: () => void;
}) {
  const timed = line.measure === "time";
  const name = `serie ${position}`;
  const last = lastSet(line, set);
  const goal = setGoalText(set, timed);
  return (
    <tr
      className={`align-top [&>td]:transition-colors [&>td]:duration-200 ${
        set.done ? "[&>td]:bg-brand-tint [&>td:first-child]:rounded-l-xl [&>td:last-child]:rounded-r-xl" : ""
      }`}
    >
      <td className="[&>button]:w-full">
        <SetNumber position={position} kind={set.kind} current={current} onClick={onOptions} />
      </td>
      <td>
        <span className="tabular flex min-h-12 items-center justify-center text-center text-sm text-text-muted">
          {last ? setText(last, unit) : "—"}
        </span>
      </td>
      <td>
        <NumberField
          decimal
          label={`Peso (${unit}), ${name}`}
          value={set.weight_g}
          parse={(text) => (text.trim() ? (parseWeight(text, unit) ?? undefined) : null)}
          format={(grams) => weightText(grams, unit)}
          onFocus={() => {
            onFocus();
            onWeightFocus(true);
          }}
          onChange={(weight_g) => onChange({ weight_g })}
        />
      </td>
      <td>
        <NumberField
          label={`${timed ? "Segundos" : "Repeticiones"}, ${name}`}
          value={timed ? set.seconds : set.reps}
          parse={amount}
          onFocus={() => {
            onFocus();
            onWeightFocus(false);
          }}
          onChange={(value) => onChange(timed ? { seconds: value } : { reps: value })}
        />
        {goal ? <span className="tabular block text-center text-xs text-text-muted">{goal}</span> : null}
        {set.rir === null ? null : (
          <span className="tabular block text-center text-xs text-text-muted">RIR {set.rir}</span>
        )}
      </td>
      <td>
        <button
          type="button"
          aria-label={`Serie ${position} hecha`}
          aria-pressed={set.done}
          onClick={() => onChange({ done: !set.done })}
          className={`hub-press flex h-11 w-full items-center justify-center rounded-xl border text-[1.375rem] ${
            set.done
              ? "border-brand bg-brand text-brand-contrast"
              : `bg-surface-sunken text-text-muted ${current ? "border-brand" : "border-transparent"}`
          }`}
        >
          <IconCheck key={String(set.done)} className={set.done ? "tonal-in" : undefined} />
        </button>
      </td>
    </tr>
  );
}

function watchViewport(change: () => void) {
  const view = window.visualViewport;
  view?.addEventListener("resize", change);
  view?.addEventListener("scroll", change);
  return () => {
    view?.removeEventListener("resize", change);
    view?.removeEventListener("scroll", change);
  };
}

/** How much of the bottom of the screen the keyboard covers. */
function useKeyboardInset(): number {
  return useSyncExternalStore(
    watchViewport,
    () => {
      const view = window.visualViewport;
      return view ? Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop)) : 0;
    },
    () => 0,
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
  const keyboard = useKeyboardInset();
  return (
    <div
      // Pressing a step must not take the focus, or the keyboard would close.
      onPointerDown={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
      style={{ "--dock": keyboard ? `${keyboard}px` : "calc(5.5rem + env(safe-area-inset-bottom, 0px))" } as React.CSSProperties}
      data-weight-dock
      className="tonal-in flex flex-col gap-1 max-md:bg-surface max-md:fixed max-md:inset-x-0 max-md:bottom-[var(--dock)] max-md:z-30 max-md:border-t max-md:border-border max-md:p-2"
    >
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

function Header({ line, children }: { line: TrainedLine; children?: React.ReactNode }) {
  const goal = goalText(line);
  return (
    <div className="flex items-start gap-2">
      <WithDrawing exerciseId={idOf(line)}>
        <h2 className="break-words text-base font-semibold">{line.name}</h2>
        {goal ? <p className="tabular text-sm text-text-muted">{goal}</p> : null}
        {line.note ? <p className="break-words text-sm">{line.note}</p> : null}
      </WithDrawing>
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
  const [weighing, setWeighing] = useState(false);
  // The buttons work on the one being typed, or else on the next one to do.
  const current =
    line.sets.find((set) => set.id === touched) ?? line.sets.find((set) => !set.done);
  const done = line.sets.filter((set) => set.done);

  return (
    <li
      aria-label={line.name}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setWeighing(false);
      }}
      className="hub-card flex flex-col gap-3 p-3"
    >
      <Header line={line}>
        <button
          type="button"
          aria-label={`Opciones de ${line.name}`}
          onClick={onOptions}
          className="hub-press flex h-11 w-11 flex-none items-center justify-center rounded-full text-lg text-text-muted"
        >
          <IconSliders />
        </button>
      </Header>
      {line.skipped ? (
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 text-sm text-text-muted">
            <p>Saltado</p>
            {done.length ? <p className="tabular">Hechas: {setsText(done, unit)}</p> : null}
          </div>
          <button type="button" onClick={onResume} className={SOFT_BUTTON}>
            Retomar
          </button>
        </div>
      ) : (
        <>
          <table className="-mx-0.5 w-[calc(100%+0.25rem)] table-fixed border-separate border-spacing-x-0 border-spacing-y-0.5 [&_td]:px-0.5 [&_td]:py-0.5">
            <thead className="text-xs text-text-muted">
              <tr className="[&>th]:font-normal">
                <th scope="col" className="w-[3.25rem]">Serie</th>
                <th scope="col">Última vez</th>
                <th scope="col">Peso ({unit})</th>
                <th scope="col">{line.measure === "time" ? "Segundos" : "Reps"}</th>
                <th scope="col" className="w-12">Hecha</th>
              </tr>
            </thead>
            <tbody>
              {line.sets.map((set, index) => (
                <SetRow
                  key={set.id}
                  line={line}
                  set={set}
                  position={index + 1}
                  unit={unit}
                  current={set.id === current?.id}
                  onFocus={() => setTouched(set.id)}
                  onWeightFocus={setWeighing}
                  onChange={(fields) => {
                    if ("done" in fields) setTouched(null);
                    onSet(set, fields);
                  }}
                  onOptions={() => onSetOptions(set)}
                />
              ))}
            </tbody>
          </table>
          <button
            type="button"
            disabled={line.sets.length >= MAX_SETS}
            onClick={onAddSet}
            className={`${SOFT_BUTTON} self-start disabled:opacity-50`}
          >
            <IconPlus />
            Agregar serie
          </button>
          {/* Last, so that closing it moves nothing that was about to be pressed. */}
          {weighing && current && (line.equipment !== "body_only" || current.weight_g !== null) ? (
            <WeightButtons
              set={current}
              barbell={line.equipment === "barbell"}
              unit={unit}
              onChange={(weight_g) => onSet(current, { weight_g })}
            />
          ) : null}
        </>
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
      <WithDrawing exerciseId={idOf(line)}>
        <h2 className="break-words text-base font-semibold">{line.name}</h2>
      </WithDrawing>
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

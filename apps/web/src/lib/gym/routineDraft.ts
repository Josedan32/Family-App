import type { components } from "@/lib/api/generated/schema";

import type { Equipment, ExerciseOption, Measure } from "./exercises";
import { formatWeight, parseWeight, weightText, type WeightUnit } from "./weight";

type Schemas = components["schemas"];
export type Routine = Schemas["RoutineResponse"];
export type SaveRoutine = Schemas["SaveRoutineRequest"];

/** 0 is Monday, as in the API. */
export const WEEKDAYS = [
  "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo",
] as const;

/** The most exercises the API takes in one routine. */
export const MAX_LINES = 60;

/** What the member types, as text: a half-written number is not an error yet. */
export interface LineFields {
  sets: string;
  targetMin: string;
  targetMax: string;
  rirMin: string;
  rirMax: string;
  failureSets: string;
  restSeconds: string;
  weight: string;
  note: string;
}

export interface DraftLine extends LineFields {
  id: string;
  exerciseKey: string | null;
  customExerciseId: string | null;
  name: string;
  measure: Measure;
  equipment: Equipment;
  /** The grams behind `weight` while nobody retypes it: rounding is only for showing. */
  savedWeight: { text: string; grams: number } | null;
}

export interface RoutineDraft {
  name: string;
  weekday: number | null;
  notes: string;
  lines: DraftLine[];
}

const NO_FIELDS: LineFields = {
  sets: "3", targetMin: "", targetMax: "", rirMin: "", rirMax: "", failureSets: "",
  restSeconds: "", weight: "", note: "",
};

export function emptyDraft(weekday: number | null): RoutineDraft {
  return { name: "", weekday, notes: "", lines: [] };
}

export function newLine(exercise: ExerciseOption, fields: Partial<LineFields> = {}): DraftLine {
  return {
    ...NO_FIELDS,
    ...fields,
    id: crypto.randomUUID(),
    exerciseKey: exercise.exerciseKey,
    customExerciseId: exercise.customExerciseId,
    name: exercise.name,
    measure: exercise.measure,
    equipment: exercise.equipment,
    savedWeight: null,
  };
}

const text = (value: number | null) => (value === null ? "" : String(value));

export function toDraft(routine: Routine, unit: WeightUnit): RoutineDraft {
  return {
    name: routine.name,
    weekday: routine.weekday,
    notes: routine.notes ?? "",
    lines: routine.exercises.map((line) => {
      const grams = line.start_weight_g;
      const weight = grams === null ? "" : weightText(grams, unit);
      return {
        id: crypto.randomUUID(),
        exerciseKey: line.exercise_key,
        customExerciseId: line.custom_exercise_id,
        name: line.name,
        measure: line.measure,
        equipment: line.equipment,
        sets: String(line.sets),
        targetMin: text(line.target_min),
        targetMax: text(line.target_max),
        rirMin: text(line.rir_min),
        rirMax: text(line.rir_max),
        failureSets: line.failure_sets ? String(line.failure_sets) : "",
        restSeconds: text(line.rest_seconds),
        weight,
        note: line.note ?? "",
        savedWeight: grams === null ? null : { text: weight, grams },
      };
    }),
  };
}

const withLines = (draft: RoutineDraft, lines: DraftLine[]): RoutineDraft => ({ ...draft, lines });

export function addExercises(draft: RoutineDraft, exercises: ExerciseOption[]): RoutineDraft {
  return withLines(draft, [...draft.lines, ...exercises.map((exercise) => newLine(exercise))]);
}

export function editLine(draft: RoutineDraft, id: string, fields: Partial<LineFields>): RoutineDraft {
  return withLines(draft, draft.lines.map((line) => (line.id === id ? { ...line, ...fields } : line)));
}

export function moveLine(draft: RoutineDraft, id: string, step: 1 | -1): RoutineDraft {
  const from = draft.lines.findIndex((line) => line.id === id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= draft.lines.length) return draft;
  const lines = [...draft.lines];
  [lines[from], lines[to]] = [lines[to], lines[from]];
  return withLines(draft, lines);
}

export function duplicateLine(draft: RoutineDraft, id: string): RoutineDraft {
  return withLines(
    draft,
    draft.lines.flatMap((line) =>
      line.id === id ? [line, { ...line, id: crypto.randomUUID() }] : [line],
    ),
  );
}

export function removeLine(draft: RoutineDraft, id: string): RoutineDraft {
  return withLines(draft, draft.lines.filter((line) => line.id !== id));
}

/** A whole number within limits, null when empty, NaN when it is neither. */
function whole(typed: string, min: number, max: number): number | null {
  const value = typed.trim();
  if (!value) return null;
  const number = /^\d+$/.test(value) ? Number(value) : NaN;
  return number >= min && number <= max ? number : NaN;
}

/** One end alone is the whole range. */
function range(low: string, high: string, min: number, max: number): [number | null, number | null] {
  const from = whole(low, min, max);
  const to = whole(high, min, max);
  return [from ?? to, to ?? from];
}

const target = (line: LineFields) => range(line.targetMin, line.targetMax, 1, 7200);
const rir = (line: LineFields) => range(line.rirMin, line.rirMax, 0, 10);
const sets = (line: LineFields) => whole(line.sets, 1, 30);
const failure = (line: LineFields) => whole(line.failureSets, 0, 30) ?? 0;
const rest = (line: LineFields) => whole(line.restSeconds, 0, 3600);

function grams(line: DraftLine, unit: WeightUnit): number | null {
  if (line.savedWeight?.text === line.weight) return line.savedWeight.grams;
  return line.weight.trim() ? (parseWeight(line.weight, unit) ?? NaN) : null;
}

export type LineErrors = Partial<
  Record<"sets" | "target" | "rir" | "failureSets" | "restSeconds" | "weight", string>
>;

export interface DraftErrors {
  name?: string;
  /** Only the lines that have some. */
  lines: Record<string, LineErrors>;
}

function badRange([low, high]: [number | null, number | null], words: string): string | undefined {
  if (Number.isNaN(low) || Number.isNaN(high)) return words;
  return low !== null && high !== null && low > high ? "El mínimo supera al máximo" : undefined;
}

export function checkLine(line: DraftLine, unit: WeightUnit): LineErrors {
  const count = sets(line);
  const checks: LineErrors = {
    sets: count === null || Number.isNaN(count) ? "Entre 1 y 30" : undefined,
    target: badRange(target(line), "Entre 1 y 7200"),
    rir: badRange(rir(line), "Entre 0 y 10"),
    failureSets:
      Number.isNaN(failure(line)) || (count !== null && failure(line) > count)
        ? "No más que las series"
        : undefined,
    restSeconds: Number.isNaN(rest(line)) ? "Entre 0 y 3600 segundos" : undefined,
    weight: Number.isNaN(grams(line, unit)) ? "Escribe un peso como 17,5" : undefined,
  };
  return Object.fromEntries(Object.entries(checks).filter(([, message]) => message));
}

export function checkDraft(draft: RoutineDraft, unit: WeightUnit): DraftErrors {
  const lines = draft.lines
    .map((line) => [line.id, checkLine(line, unit)] as const)
    .filter(([, errors]) => Object.keys(errors).length > 0);
  return {
    ...(draft.name.trim() ? {} : { name: "Escribe un nombre" }),
    lines: Object.fromEntries(lines),
  };
}

export function hasErrors(errors: DraftErrors): boolean {
  return Boolean(errors.name) || Object.keys(errors.lines).length > 0;
}

/** Only for a draft that `checkDraft` finds nothing wrong with. */
export function toRequest(draft: RoutineDraft, unit: WeightUnit) {
  return {
    name: draft.name.trim(),
    weekday: draft.weekday,
    notes: draft.notes.trim() || null,
    exercises: draft.lines.map((line) => {
      const [targetMin, targetMax] = target(line);
      const [rirMin, rirMax] = rir(line);
      return {
        exercise_key: line.exerciseKey,
        custom_exercise_id: line.customExerciseId,
        sets: sets(line) ?? 1,
        target_min: targetMin,
        target_max: targetMax,
        rir_min: rirMin,
        rir_max: rirMax,
        failure_sets: failure(line),
        rest_seconds: rest(line),
        start_weight_g: grams(line, unit),
        note: line.note.trim() || null,
      };
    }),
  } satisfies SaveRoutine;
}

const span = ([low, high]: [number | null, number | null]) =>
  low === high ? String(low) : `${low}–${high}`;

/** "4 × 8–12 · RIR 1–2 · 1 al fallo · 17,5 lb". Leaves out what is empty or wrong. */
export function lineSummary(line: DraftLine, unit: WeightUnit): string {
  const errors = checkLine(line, unit);
  const count = errors.sets ? "?" : line.sets;
  const goal = target(line);
  const reserve = rir(line);
  const weight = grams(line, unit);
  const reps = line.measure === "time" ? `${span(goal)} seg` : span(goal);
  return [
    errors.target || goal[0] === null ? `${count} ${count === "1" ? "serie" : "series"}` : `${count} × ${reps}`,
    ...(errors.rir || reserve[0] === null ? [] : [`RIR ${span(reserve)}`]),
    ...(errors.failureSets || !failure(line) ? [] : [`${failure(line)} al fallo`]),
    ...(errors.weight || weight === null ? [] : [formatWeight(weight, unit)]),
  ].join(" · ");
}

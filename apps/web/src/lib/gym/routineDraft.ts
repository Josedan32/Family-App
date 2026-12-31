import type { components } from "@/lib/api/generated/schema";

import type { Equipment, ExerciseOption, Measure } from "./exercises";
import { parseWeight, weightText, type WeightUnit } from "./weight";

type Schemas = components["schemas"];
export type Routine = Schemas["RoutineResponse"];
type SaveLine = Schemas["RoutineExerciseBody"];
type SummaryField = "sets" | "target_min" | "target_max" | "failure_sets" | "start_weight_g";
/** Each set on its own: the summary of a line is for the previous web. */
export type SaveRoutine = Omit<Schemas["SaveRoutineRequest"], "exercises"> & {
  exercises: (Omit<SaveLine, SummaryField | "planned_sets"> & {
    planned_sets: NonNullable<SaveLine["planned_sets"]>;
  })[];
};
export type SetKind = Schemas["PlannedSetBody"]["kind"];

/** 0 is Monday, as in the API. */
export const WEEKDAYS = [
  "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo",
] as const;

/** The most exercises the API takes in one routine. */
export const MAX_LINES = 60;

/** The most sets the API takes in one exercise. */
export const MAX_PLANNED = 30;

export const KIND_LABEL: Record<SetKind, string> = {
  warmup: "Calentamiento", working: "Efectiva", drop: "Descendente",
};

/** What the member types, as text: a half-written number is not an error yet. */
export interface SetFields {
  kind: SetKind;
  /** Repetitions or seconds: "8-10" or "10". */
  goal: string;
  weight: string;
  toFailure: boolean;
}

export interface DraftSet extends SetFields {
  id: string;
  /** The grams behind `weight` while nobody retypes it: rounding is only for showing. */
  savedWeight: { text: string; grams: number } | null;
}

export interface LineFields {
  rirMin: string;
  rirMax: string;
  restSeconds: string;
  note: string;
}

export interface DraftLine extends LineFields {
  id: string;
  exerciseKey: string | null;
  customExerciseId: string | null;
  name: string;
  measure: Measure;
  equipment: Equipment;
  sets: DraftSet[];
}

export interface RoutineDraft {
  name: string;
  weekday: number | null;
  notes: string;
  lines: DraftLine[];
}

const NO_FIELDS: LineFields = { rirMin: "", rirMax: "", restSeconds: "", note: "" };
const DEFAULT_SETS = 3;

export function newSet(fields: Partial<Omit<DraftSet, "id">> = {}): DraftSet {
  return {
    kind: "working", goal: "", weight: "", toFailure: false, savedWeight: null, ...fields,
    id: crypto.randomUUID(),
  };
}

export function emptyDraft(weekday: number | null): RoutineDraft {
  return { name: "", weekday, notes: "", lines: [] };
}

export function newLine(
  exercise: ExerciseOption,
  fields: Partial<LineFields & Pick<DraftLine, "sets">> = {},
): DraftLine {
  return {
    ...NO_FIELDS,
    sets: Array.from({ length: DEFAULT_SETS }, () => newSet()),
    ...fields,
    id: crypto.randomUUID(),
    exerciseKey: exercise.exerciseKey,
    customExerciseId: exercise.customExerciseId,
    name: exercise.name,
    measure: exercise.measure,
    equipment: exercise.equipment,
  };
}

const text = (value: number | null) => (value === null ? "" : String(value));

/** The weight as it is shown, which remembers what it was. */
export function weightFields(
  grams: number | null, unit: WeightUnit,
): Pick<DraftSet, "weight" | "savedWeight"> {
  if (grams === null) return { weight: "", savedWeight: null };
  const shown = weightText(grams, unit);
  return { weight: shown, savedWeight: { text: shown, grams } };
}

/** As it is typed: "8-10", "10" or nothing. */
export function goalField(low: number | null | undefined, high: number | null | undefined): string {
  if (low == null) return "";
  return high == null || low === high ? String(low) : `${low}-${high}`;
}

export function toDraft(routine: Routine, unit: WeightUnit): RoutineDraft {
  return {
    name: routine.name,
    weekday: routine.weekday,
    notes: routine.notes ?? "",
    lines: routine.exercises.map((line) => ({
      id: crypto.randomUUID(),
      exerciseKey: line.exercise_key,
      customExerciseId: line.custom_exercise_id,
      name: line.name,
      measure: line.measure,
      equipment: line.equipment,
      sets: line.planned_sets.map((one) =>
        newSet({
          kind: one.kind,
          goal: goalField(one.target_min, one.target_max),
          toFailure: one.to_failure,
          ...weightFields(one.weight_g ?? null, unit),
        }),
      ),
      rirMin: text(line.rir_min),
      rirMax: text(line.rir_max),
      restSeconds: text(line.rest_seconds),
      note: line.note ?? "",
    })),
  };
}

const withLines = (draft: RoutineDraft, lines: DraftLine[]): RoutineDraft => ({ ...draft, lines });

export function addExercises(draft: RoutineDraft, exercises: ExerciseOption[]): RoutineDraft {
  return withLines(draft, [...draft.lines, ...exercises.map((exercise) => newLine(exercise))]);
}

export function editLine(draft: RoutineDraft, id: string, fields: Partial<LineFields>): RoutineDraft {
  return withLines(draft, draft.lines.map((line) => (line.id === id ? { ...line, ...fields } : line)));
}

const withSets = (
  draft: RoutineDraft, lineId: string, change: (sets: DraftSet[]) => DraftSet[],
): RoutineDraft =>
  withLines(
    draft,
    draft.lines.map((line) => (line.id === lineId ? { ...line, sets: change(line.sets) } : line)),
  );

/** Only that one: the others keep their own. */
export function editSet(
  draft: RoutineDraft, lineId: string, setId: string, fields: Partial<SetFields>,
): RoutineDraft {
  return withSets(draft, lineId, (sets) =>
    sets.map((one) => (one.id === setId ? { ...one, ...fields } : one)),
  );
}

/** Like the last one, to adjust. */
export function addSet(draft: RoutineDraft, lineId: string): RoutineDraft {
  return withSets(draft, lineId, (sets) =>
    sets.length < MAX_PLANNED ? [...sets, newSet(sets.at(-1))] : sets,
  );
}

export function removeSet(draft: RoutineDraft, lineId: string, setId: string): RoutineDraft {
  return withSets(draft, lineId, (sets) => sets.filter((one) => one.id !== setId));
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
      line.id === id
        ? [line, { ...line, id: crypto.randomUUID(), sets: line.sets.map((one) => newSet(one)) }]
        : [line],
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
function range(low: string, high: string, min: number, max: number): Goal {
  const from = whole(low, min, max);
  const to = whole(high, min, max);
  return [from ?? to, to ?? from];
}

type Goal = [number | null, number | null];

const GOAL = /^(\d+)(?:\s*(?:[-–—,.\s]|a)\s*(\d+))?$/;

/** "8-10" or "10"; a comma will do, because some number pads have no dash. */
export function readGoal(typed: string): Goal | undefined {
  const value = typed.trim();
  if (!value) return [null, null];
  const match = GOAL.exec(value);
  if (!match) return undefined;
  const low = Number(match[1]);
  const high = Number(match[2] ?? match[1]);
  return low >= 1 && low <= high && high <= 7200 ? [low, high] : undefined;
}

const rir = (line: LineFields) => range(line.rirMin, line.rirMax, 0, 10);
const rest = (line: LineFields) => whole(line.restSeconds, 0, 3600);

function grams(set: DraftSet, unit: WeightUnit): number | null {
  if (set.savedWeight?.text === set.weight) return set.savedWeight.grams;
  return set.weight.trim() ? (parseWeight(set.weight, unit) ?? NaN) : null;
}

export type SetErrors = Partial<Record<"goal" | "weight", string>>;
export type LineErrors = Partial<Record<"sets" | "rir" | "restSeconds", string>> & {
  /** Only the sets that have some. */
  bySet?: Record<string, SetErrors>;
};

export interface DraftErrors {
  name?: string;
  /** Only the lines that have some. */
  lines: Record<string, LineErrors>;
}

const present = <Checks extends object>(checks: Checks) =>
  Object.fromEntries(Object.entries(checks).filter(([, found]) => found)) as Partial<Checks>;

function badRange([low, high]: Goal, words: string): string | undefined {
  if (Number.isNaN(low) || Number.isNaN(high)) return words;
  return low !== null && high !== null && low > high ? "El mínimo supera al máximo" : undefined;
}

function checkSet(set: DraftSet, unit: WeightUnit): SetErrors {
  return present({
    goal: readGoal(set.goal) ? undefined : "Escribe 8-10 o 10",
    weight: Number.isNaN(grams(set, unit)) ? "Escribe un peso como 17,5" : undefined,
  });
}

export function checkLine(line: DraftLine, unit: WeightUnit): LineErrors {
  const bySet = line.sets
    .map((set) => [set.id, checkSet(set, unit)] as const)
    .filter(([, errors]) => Object.keys(errors).length > 0);
  return present({
    sets: line.sets.length ? undefined : `Entre 1 y ${MAX_PLANNED}`,
    rir: badRange(rir(line), "Entre 0 y 10"),
    restSeconds: Number.isNaN(rest(line)) ? "Entre 0 y 3600 segundos" : undefined,
    bySet: bySet.length ? Object.fromEntries(bySet) : undefined,
  });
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
      const [rirMin, rirMax] = rir(line);
      return {
        exercise_key: line.exerciseKey,
        custom_exercise_id: line.customExerciseId,
        planned_sets: line.sets.map((set) => {
          const [low, high] = readGoal(set.goal) ?? [null, null];
          return {
            kind: set.kind,
            target_min: low,
            target_max: high,
            weight_g: grams(set, unit),
            to_failure: set.toFailure,
          };
        }),
        rir_min: rirMin,
        rir_max: rirMax,
        rest_seconds: rest(line),
        note: line.note.trim() || null,
      };
    }),
  } satisfies SaveRoutine;
}

export const span = (low: number | string, high: number | string | null | undefined) =>
  high == null || low === high ? String(low) : `${low}–${high}`;

/** Of every number there is, from the least to the most; null when there is none. */
function reach(numbers: (number | null)[]): [number, number] | null {
  const known = numbers.filter((one): one is number => one !== null && !Number.isNaN(one));
  return known.length ? [Math.min(...known), Math.max(...known)] : null;
}

/**
 * "4 × 8–12 · RIR 1–2 · 1 al fallo · 17,5 lb" when its sets are alike, and
 * "4 series · 6–12 reps · 20–50 lb" when they are not. Leaves out what is empty or wrong.
 */
export function lineSummary(line: DraftLine, unit: WeightUnit): string {
  const { sets } = line;
  const count = sets.length;
  const alike = sets.every((one) => one.kind === "working" && one.goal === sets[0].goal);
  const goal = reach(sets.flatMap((one) => readGoal(one.goal) ?? []));
  const weight = reach(sets.map((one) => grams(one, unit)));
  const failure = sets.filter((one) => one.toFailure).length;
  const reserve = rir(line);
  const timed = line.measure === "time";
  const series = `${count || "?"} ${count === 1 ? "serie" : "series"}`;
  return [
    ...(goal && alike
      ? [`${count} × ${span(...goal)}${timed ? " seg" : ""}`]
      : [series, ...(goal ? [`${span(...goal)} ${timed ? "seg" : "reps"}`] : [])]),
    ...(badRange(reserve, "x") || reserve[0] === null ? [] : [`RIR ${span(reserve[0], reserve[1])}`]),
    ...(failure ? [`${failure} al fallo`] : []),
    ...(weight ? [`${span(weightText(weight[0], unit), weightText(weight[1], unit))} ${unit}`] : []),
  ].join(" · ");
}

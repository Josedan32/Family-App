import type { components } from "@/lib/api/generated/schema";

import type { Routine } from "./routineDraft";
import { weightText, type WeightUnit } from "./weight";

type Schemas = components["schemas"];
export type ApiSession = Schemas["SessionResponse"];
export type SessionSummary = Schemas["SessionSummaryResponse"];
export type SessionPage = Schemas["SessionListResponse"];
export type GymRecord = Schemas["RecordResponse"];
export type LastTime = Schemas["LastTimeResponse"];
/** Without the revision, which belongs to the sending and not to what was trained. */
export type SessionBody = Omit<Schemas["SaveSessionRequest"], "revision">;

type ApiLine = ApiSession["exercises"][number];
type ApiSet = ApiLine["sets"][number];
export type SetKind = ApiSet["kind"];

export type Exercise = Pick<
  ApiLine, "exercise_key" | "custom_exercise_id" | "name" | "measure" | "equipment"
>;

/** The ids are of this device only: they tell the rows apart on screen. */
export type TrainedSet = Required<ApiSet> & { id: string };
export type TrainedLine = Omit<ApiLine, "sets" | "estimated_1rm_g"> & {
  id: string;
  /** None: it was skipped. */
  sets: TrainedSet[];
};

export interface TrainedSession {
  id: string;
  routineId: string | null;
  name: string;
  startedAt: string;
  finishedAt: string | null;
  notes: string | null;
  lines: TrainedLine[];
}

/** The most the API takes. */
export const MAX_SETS = 50;
export const FREE_NAME = "Entrenamiento libre";
/** How many sets an exercise without a plan starts with. */
const DEFAULT_SETS = 3;

const NO_GOAL = {
  target_sets: null, target_min: null, target_max: null, rir_min: null, rir_max: null,
  failure_sets: 0, rest_seconds: null,
} as const;

const EMPTY = { weight_g: null, reps: null, seconds: null, rir: null } as const;
type Values = Pick<TrainedSet, keyof typeof EMPTY>;

const values = ({ weight_g, reps, seconds, rir }: Partial<Values>): Values => ({
  weight_g: weight_g ?? null, reps: reps ?? null, seconds: seconds ?? null, rir: rir ?? null,
});

/** The values of the set in that place the last time; past the end, those of the last one. */
function before(last: LastTime | null, index: number): Values | null {
  const working = last?.sets.filter((one) => one.kind === "working") ?? [];
  const same = working[Math.min(index, working.length - 1)];
  return same ? values(same) : null;
}

function plannedSets(count: number, last: LastTime | null, first: Values = EMPTY): TrainedSet[] {
  return Array.from({ length: count }, (_, index) => ({
    ...(before(last, index) ?? first), id: crypto.randomUUID(), kind: "working", done: false,
  }));
}

export function startFree(id: string, now: Date): TrainedSession {
  return {
    id, routineId: null, name: FREE_NAME, startedAt: now.toISOString(), finishedAt: null,
    notes: null, lines: [],
  };
}

/** A copy of the plan: changing the routine later does not touch it. */
export function startRoutine(id: string, routine: Routine, now: Date): TrainedSession {
  return {
    ...startFree(id, now),
    routineId: routine.id,
    name: routine.name,
    lines: routine.exercises.map(({ sets, start_weight_g, ...line }) => ({
      ...line,
      id: crypto.randomUUID(),
      target_sets: sets,
      sets: plannedSets(sets, line.last_time, {
        ...EMPTY,
        weight_g: start_weight_g,
        [line.measure === "time" ? "seconds" : "reps"]: line.target_min,
      }),
    })),
  };
}

export function fromApi(session: ApiSession): TrainedSession {
  return {
    id: session.id,
    routineId: session.routine_id,
    name: session.name,
    startedAt: session.started_at,
    finishedAt: session.finished_at,
    notes: session.notes,
    lines: session.exercises.map((exercise) => {
      const { sets, ...line } = exercise;
      return {
        ...line,
        id: crypto.randomUUID(),
        sets: sets.map((one) => ({
          ...values(one), id: crypto.randomUUID(), kind: one.kind, done: one.done ?? false,
        })),
      };
    }),
  };
}

export function toBody(session: TrainedSession): SessionBody {
  return {
    routine_id: session.routineId,
    name: session.name,
    started_at: session.startedAt,
    finished_at: session.finishedAt,
    notes: session.notes?.trim() || null,
    exercises: session.lines.map((line) => ({
      exercise_key: line.exercise_key,
      custom_exercise_id: line.custom_exercise_id,
      target_sets: line.target_sets,
      target_min: line.target_min,
      target_max: line.target_max,
      rir_min: line.rir_min,
      rir_max: line.rir_max,
      failure_sets: line.failure_sets,
      rest_seconds: line.rest_seconds,
      note: line.note?.trim() || null,
      sets: line.sets.map((one) => ({ kind: one.kind, ...values(one), done: one.done })),
    })),
  };
}

const withLine = (
  session: TrainedSession, id: string, change: (line: TrainedLine) => TrainedLine,
): TrainedSession => ({
  ...session, lines: session.lines.map((line) => (line.id === id ? change(line) : line)),
});

export function editLine(
  session: TrainedSession, lineId: string, fields: Partial<Pick<TrainedLine, "note">>,
): TrainedSession {
  return withLine(session, lineId, (line) => ({ ...line, ...fields }));
}

export function editSet(
  session: TrainedSession, lineId: string, setId: string, fields: Partial<Omit<TrainedSet, "id">>,
): TrainedSession {
  return withLine(session, lineId, (line) => ({
    ...line, sets: line.sets.map((one) => (one.id === setId ? { ...one, ...fields } : one)),
  }));
}

/** Like the last one, still to do. */
export function addSet(session: TrainedSession, lineId: string): TrainedSession {
  return withLine(session, lineId, (line) => {
    const last = line.sets.at(-1);
    const [fresh] = plannedSets(1, line.last_time);
    return { ...line, sets: [...line.sets, last ? { ...fresh, ...values(last) } : fresh] };
  });
}

export function removeSet(session: TrainedSession, lineId: string, setId: string): TrainedSession {
  return withLine(session, lineId, (line) => ({
    ...line, sets: line.sets.filter((one) => one.id !== setId),
  }));
}

export function removeLine(session: TrainedSession, lineId: string): TrainedSession {
  return { ...session, lines: session.lines.filter((line) => line.id !== lineId) };
}

/** What was done stays. */
export function skipLine(session: TrainedSession, lineId: string): TrainedSession {
  return withLine(session, lineId, (line) => ({ ...line, sets: line.sets.filter((one) => one.done) }));
}

export function resumeLine(session: TrainedSession, lineId: string): TrainedSession {
  return withLine(session, lineId, (line) => ({
    ...line, sets: plannedSets(line.target_sets ?? DEFAULT_SETS, line.last_time),
  }));
}

function identity(exercise: Exercise): Exercise {
  const { exercise_key, custom_exercise_id, name, measure, equipment } = exercise;
  return { exercise_key, custom_exercise_id, name, measure, equipment };
}

export function addLines(
  session: TrainedSession, added: { exercise: Exercise; lastTime: LastTime | null }[],
): TrainedSession {
  const lines = added.map(({ exercise, lastTime }): TrainedLine => ({
    ...NO_GOAL, ...identity(exercise), id: crypto.randomUUID(), note: null, last_time: lastTime,
    sets: plannedSets(DEFAULT_SETS, lastTime),
  }));
  return { ...session, lines: [...session.lines, ...lines] };
}

/** The new one takes the sets that were left; the ones already done stay with the old one. */
export function swapLine(
  session: TrainedSession, lineId: string, exercise: Exercise, lastTime: LastTime | null,
): TrainedSession {
  return {
    ...session,
    lines: session.lines.flatMap((line) => {
      if (line.id !== lineId) return [line];
      const done = line.sets.filter((one) => one.done);
      const left = line.sets.length - done.length || line.target_sets || DEFAULT_SETS;
      const sameMeasure = line.measure === exercise.measure;
      const swapped: TrainedLine = {
        ...line,
        ...(sameMeasure ? {} : { target_min: null, target_max: null, rir_min: null, rir_max: null }),
        ...identity(exercise),
        id: crypto.randomUUID(),
        note: null,
        last_time: lastTime,
        sets: plannedSets(left, lastTime),
      };
      return done.length ? [{ ...line, sets: done }, swapped] : [swapped];
    }),
  };
}

type Identity = Pick<Exercise, "exercise_key" | "custom_exercise_id">;

export const sameExercise = (a: Identity, b: Identity) =>
  a.exercise_key === b.exercise_key && a.custom_exercise_id === b.custom_exercise_id;

const untouched = (one: TrainedSet) => !one.done && Object.values(values(one)).every((v) => v === null);

/** Takes from the API the last time of an exercise that was added here without knowing it. */
export function absorb(session: TrainedSession, answer: ApiSession): TrainedSession {
  let changed = false;
  const lines = session.lines.map((line) => {
    if (line.last_time) return line;
    const last = answer.exercises.find((one) => sameExercise(one, line))?.last_time;
    if (!last) return line;
    changed = true;
    return {
      ...line,
      last_time: last,
      sets: line.sets.map((one, index) => (untouched(one) ? { ...one, ...before(last, index) } : one)),
    };
  });
  return changed ? { ...session, lines } : session;
}

export interface OneRepMax extends Identity {
  name: string;
  grams: number;
}

export function oneRepMaxes(answer: ApiSession): OneRepMax[] {
  return answer.exercises.flatMap(({ exercise_key, custom_exercise_id, name, estimated_1rm_g }) =>
    estimated_1rm_g === null ? [] : [{ exercise_key, custom_exercise_id, name, grams: estimated_1rm_g }],
  );
}

export function countSets(session: TrainedSession): { done: number; total: number } {
  const sets = session.lines.flatMap((line) => line.sets);
  return { done: sets.filter((one) => one.done).length, total: sets.length };
}

const span = (low: number, high: number | null) =>
  high === null || low === high ? String(low) : `${low}–${high}`;

/** "3 × 8–12 · RIR 1–2 · 1 al fallo". Empty for one added on the spot. */
export function goalText(line: TrainedLine): string {
  if (line.target_sets === null) return "";
  const sets = line.target_sets === 1 ? "1 serie" : `${line.target_sets} series`;
  const unit = line.measure === "time" ? " seg" : "";
  return [
    line.target_min === null
      ? sets
      : `${line.target_sets} × ${span(line.target_min, line.target_max)}${unit}`,
    ...(line.rir_min === null ? [] : [`RIR ${span(line.rir_min, line.rir_max)}`]),
    ...(line.failure_sets ? [`${line.failure_sets} al fallo`] : []),
  ].join(" · ");
}

export function setText(
  one: Pick<ApiSet, "weight_g" | "reps" | "seconds">, unit: WeightUnit,
): string {
  const { weight_g, reps, seconds } = one;
  const amount = seconds != null ? `${seconds} seg` : reps != null ? String(reps) : "";
  if (!weight_g) return seconds == null && amount ? `${amount} reps` : amount || "—";
  const weight = weightText(weight_g, unit);
  return amount ? `${weight} × ${amount}` : weight;
}

/** "45 × 8 · 12 reps · 40 seg". */
export function setsText(sets: ApiSet[], unit: WeightUnit): string {
  return sets.map((one) => setText(one, unit)).join(" · ");
}

export function minutesBetween(start: string, end: string): number {
  return Math.max(0, Math.floor((Date.parse(end) - Date.parse(start)) / 60_000));
}

export function durationText(start: string, end: string): string {
  const minutes = minutesBetween(start, end);
  const hours = Math.floor(minutes / 60);
  if (!hours) return `${minutes} min`;
  return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
}

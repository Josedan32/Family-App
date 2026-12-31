import type { components } from "@/lib/api/generated/schema";

import { clockText } from "./rest";
import { span, type Routine } from "./routineDraft";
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

export type Exercise = Pick<
  ApiLine, "exercise_key" | "custom_exercise_id" | "name" | "measure" | "equipment"
>;

/** The ids are of this device only: they tell the rows apart on screen. */
export type TrainedSet = Required<ApiSet> & { id: string };
export type TrainedLine = Omit<ApiLine, "sets" | "estimated_1rm_g"> & {
  id: string;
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

const EMPTY = { weight_g: null, reps: null, seconds: null, rir: null } as const;
type Values = Pick<TrainedSet, keyof typeof EMPTY>;
type Goal = Pick<TrainedSet, "kind" | "target_min" | "target_max" | "to_failure">;

const NO_GOAL: Goal = { kind: "working", target_min: null, target_max: null, to_failure: false };

const values = ({ weight_g, reps, seconds, rir }: Partial<Values>): Values => ({
  weight_g: weight_g ?? null, reps: reps ?? null, seconds: seconds ?? null, rir: rir ?? null,
});

const goalOf = ({ kind, target_min, target_max, to_failure }: Pick<Goal, "kind"> & Partial<Goal>): Goal => ({
  kind, target_min: target_min ?? null, target_max: target_max ?? null, to_failure: to_failure ?? false,
});

/** The same set of the last time: the second working one, with the second working one. */
function equivalent(last: LastTime | null, sets: Pick<Goal, "kind">[], index: number): ApiSet | null {
  const { kind } = sets[index];
  const place = sets.slice(0, index).filter((one) => one.kind === kind).length;
  return last?.sets.filter((one) => one.kind === kind)[place] ?? null;
}

export function lastSet(line: Pick<TrainedLine, "sets" | "last_time">, set: TrainedSet): ApiSet | null {
  return equivalent(line.last_time, line.sets, line.sets.indexOf(set));
}

type Plan = Goal & { weight_g: number | null };

/** Still to do, each with what its equal had the last time or, without one, with its own plan. */
function freshSets(plans: Plan[], last: LastTime | null, measure: Exercise["measure"]): TrainedSet[] {
  return plans.map((plan, index) => {
    const before = equivalent(last, plans, index);
    const filled = before ?? {
      weight_g: plan.weight_g, [measure === "time" ? "seconds" : "reps"]: plan.target_min,
    };
    // The RIR is not on the row, and must not be noted without being seen.
    return { ...goalOf(plan), ...values(filled), rir: null, id: crypto.randomUUID(), done: false };
  });
}

const unplanned = (): Plan[] => Array(DEFAULT_SETS).fill({ ...NO_GOAL, weight_g: null });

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
    lines: routine.exercises.map((line) => ({
      ...identity(line),
      id: crypto.randomUUID(),
      rir_min: line.rir_min,
      rir_max: line.rir_max,
      rest_seconds: line.rest_seconds,
      note: line.note,
      skipped: false,
      last_time: line.last_time,
      sets: freshSets(
        line.planned_sets.map((one) => ({ ...goalOf(one), weight_g: one.weight_g ?? null })),
        line.last_time,
        line.measure,
      ),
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
    lines: session.exercises.map((line) => ({
      ...identity(line),
      id: crypto.randomUUID(),
      rir_min: line.rir_min,
      rir_max: line.rir_max,
      rest_seconds: line.rest_seconds,
      note: line.note,
      skipped: line.skipped,
      last_time: line.last_time,
      sets: line.sets.map((one) => ({
        ...goalOf(one), ...values(one), id: crypto.randomUUID(), done: one.done ?? false,
      })),
    })),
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
      rir_min: line.rir_min,
      rir_max: line.rir_max,
      rest_seconds: line.rest_seconds,
      note: line.note?.trim() || null,
      skipped: line.skipped,
      sets: line.sets.map((one) => ({ ...values(one), ...goalOf(one), done: one.done })),
    })),
  };
}

const withLine = (
  session: TrainedSession, id: string, change: (line: TrainedLine) => TrainedLine,
): TrainedSession => ({
  ...session, lines: session.lines.map((line) => (line.id === id ? change(line) : line)),
});

export function editLine(
  session: TrainedSession, lineId: string, fields: Partial<Pick<TrainedLine, "note" | "rest_seconds" | "skipped">>,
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

/** Like the one before, still to do. */
export function addSet(session: TrainedSession, lineId: string): TrainedSession {
  return withLine(session, lineId, (line) => {
    const last = line.sets.at(-1) ?? { ...NO_GOAL, ...EMPTY };
    return {
      ...line, sets: [...line.sets, { ...last, id: crypto.randomUUID(), rir: null, done: false }],
    };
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

/** Its sets stay as they are, for when it is taken up again; the ones to do no longer count. */
export const skipLine = (session: TrainedSession, lineId: string) =>
  editLine(session, lineId, { skipped: true });

export const resumeLine = (session: TrainedSession, lineId: string) =>
  editLine(session, lineId, { skipped: false });

function identity(exercise: Exercise): Exercise {
  const { exercise_key, custom_exercise_id, name, measure, equipment } = exercise;
  return { exercise_key, custom_exercise_id, name, measure, equipment };
}

export function addLines(
  session: TrainedSession, added: { exercise: Exercise; lastTime: LastTime | null }[],
): TrainedSession {
  const lines = added.map(({ exercise, lastTime }): TrainedLine => ({
    ...identity(exercise), id: crypto.randomUUID(), rir_min: null, rir_max: null,
    rest_seconds: null, note: null, skipped: false, last_time: lastTime,
    sets: freshSets(unplanned(), lastTime, exercise.measure),
  }));
  return { ...session, lines: [...session.lines, ...lines] };
}

/** The new one takes the sets that were left, with their goals; the ones already done stay with the old one. */
export function swapLine(
  session: TrainedSession, lineId: string, exercise: Exercise, lastTime: LastTime | null,
): TrainedSession {
  return {
    ...session,
    lines: session.lines.flatMap((line) => {
      if (line.id !== lineId) return [line];
      const done = line.sets.filter((one) => one.done);
      const left = line.sets.filter((one) => !one.done);
      const sameMeasure = line.measure === exercise.measure;
      const plans = left.map((one): Plan => ({
        ...(sameMeasure ? goalOf(one) : { ...NO_GOAL, kind: one.kind }), weight_g: null,
      }));
      const swapped: TrainedLine = {
        ...line,
        ...(sameMeasure ? {} : { rir_min: null, rir_max: null }),
        ...identity(exercise),
        id: crypto.randomUUID(),
        note: null,
        skipped: false,
        last_time: lastTime,
        sets: freshSets(plans.length ? plans : unplanned(), lastTime, exercise.measure),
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
      sets: line.sets.map((one, index) => {
        const before = untouched(one) && equivalent(last, line.sets, index);
        return before ? { ...one, ...values(before), rir: null } : one;
      }),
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
  const sets = session.lines.flatMap((line) =>
    line.skipped ? line.sets.filter((one) => one.done) : line.sets,
  );
  return { done: sets.filter((one) => one.done).length, total: sets.length };
}

/** "RIR 1–2 · Descanso 1:30": what is the same for every set. */
export function goalText(line: TrainedLine): string {
  return [
    ...(line.rir_min === null ? [] : [`RIR ${span(line.rir_min, line.rir_max)}`]),
    ...(line.rest_seconds ? [`Descanso ${clockText(line.rest_seconds)}`] : []),
  ].join(" · ");
}

/** "8–12 al fallo". Empty for a set without a goal. */
export function setGoalText(one: TrainedSet, timed: boolean): string {
  return [
    ...(one.target_min === null ? [] : [`${span(one.target_min, one.target_max)}${timed ? " seg" : ""}`]),
    ...(one.to_failure ? ["al fallo"] : []),
  ].join(" ");
}

type Lifted = Pick<ApiSet, "weight_g" | "reps" | "seconds">;

export function setText(one: Lifted, unit: WeightUnit): string {
  const { weight_g, reps, seconds } = one;
  const amount = seconds != null ? `${seconds} seg` : reps != null ? String(reps) : "";
  if (!weight_g) return seconds == null && amount ? `${amount} reps` : amount || "—";
  const weight = weightText(weight_g, unit);
  return amount ? `${weight} × ${amount}` : weight;
}

/** "45 × 8 · 12 reps · 40 seg". */
export function setsText(sets: Lifted[], unit: WeightUnit): string {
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

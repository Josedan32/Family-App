import type { Routine } from "@/lib/gym/routineDraft";
import type { ApiSession, LastTime } from "@/lib/gym/session";

type Line = Routine["exercises"][number];
type ApiLine = ApiSession["exercises"][number];
type ApiSet = ApiLine["sets"][number];
type PlannedSet = Line["planned_sets"][number];

export const apiSet = (fields: Partial<ApiSet> = {}): ApiSet => ({
  kind: "working", weight_g: 20412, reps: 8, seconds: null, rir: null, target_min: 8,
  target_max: 12, to_failure: false, done: true, ...fields,
});

export const lastTime = (...sets: ApiSet[]): LastTime => ({ performed_on: "2026-12-28", sets });

const EXERCISE = {
  exercise_key: "Bench", custom_exercise_id: null, name: "Press de banca con barra",
  measure: "reps", equipment: "barbell",
} as const;

export const planned = (fields: Partial<PlannedSet> = {}): PlannedSet => ({
  kind: "working", target_min: 8, target_max: 12, weight_g: 20412, to_failure: false, ...fields,
});

/** What the previous web reads. This one does not look at it. */
const SUMMARY = { sets: 9, target_min: 99, target_max: 99, failure_sets: 9, start_weight_g: 99 };

export const routineLine = (fields: Partial<Line> = {}): Line => ({
  ...EXERCISE, ...SUMMARY, planned_sets: [planned(), planned(), planned({ to_failure: true })],
  rir_min: 1, rir_max: 2, rest_seconds: 90, note: null, last_time: null, ...fields,
});

export const PLANK = {
  exercise_key: "Plank", name: "Plancha abdominal", measure: "time", equipment: "body_only",
} as const;

export const routineOf = (...exercises: Line[]): Routine => ({
  id: "r1", name: "Empuje", weekday: 2, notes: null, exercises,
});

export const apiLine = (fields: Partial<ApiLine> = {}): ApiLine => ({
  ...EXERCISE, rir_min: null, rir_max: null, rest_seconds: 90, note: null, skipped: false,
  sets: [apiSet()], last_time: null, estimated_1rm_g: null, ...fields,
});

export const apiSession = (fields: Partial<ApiSession> = {}): ApiSession => ({
  id: "s1", revision: 1, routine_id: "r1", name: "Empuje", performed_on: "2026-12-30",
  started_at: "2026-12-30T23:00:00Z", finished_at: null, notes: null, exercises: [apiLine()],
  records: [], ...fields,
});

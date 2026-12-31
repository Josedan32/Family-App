import { vi } from "vitest";

import type { ExerciseList } from "@/lib/gym/exercises";
import type { ExerciseCard, ExerciseProgress, Progress } from "@/lib/gym/progress";
import type { Routine } from "@/lib/gym/routineDraft";

import { sessionApi } from "./gymSessionServer";

type Failure = { status: number; type: string; title: string } | "offline" | null;

const entry = (
  key: string, name: string, equipment: ExerciseList["catalog"][number]["equipment"],
  muscle: ExerciseList["catalog"][number]["primary_muscles"][number],
  more: Partial<ExerciseList["catalog"][number]> = {},
): ExerciseList["catalog"][number] => ({
  key, name, name_en: key.replaceAll("_", " "), aliases: [], primary_muscles: [muscle],
  secondary_muscles: [], equipment, category: "strength", level: "beginner", measure: "reps",
  drawing: null, poses: 0, ...more,
});

export const CATALOG = [
  entry("Bench", "Press de banca con barra", "barbell", "chest", {
    drawing: "bench", poses: 2, primary_muscles: ["chest", "shoulders"], secondary_muscles: ["triceps"],
  }),
  entry("Curl", "Curl de bíceps con mancuernas", "dumbbell", "biceps"),
  entry("Pulldown", "Jalón al pecho", "cable", "lats"),
  entry("Plank", "Plancha abdominal", "body_only", "abdominals", { measure: "time" }),
  ...Array.from({ length: 60 }, (_, i) => entry(`Leg_${i}`, `Zancada ${i}`, "machine", "quadriceps")),
];

const GUIDE = { instructions: ["Baja la barra.", "Empújala."], tips: ["Pies firmes."] };

/** What the page of an exercise gets: nothing in English. */
export const cardOf = (exercise: ExerciseList["catalog"][number]): ExerciseCard => ({
  exercise_key: exercise.key, custom_exercise_id: null, name: exercise.name,
  measure: exercise.measure, equipment: exercise.equipment,
  primary_muscles: exercise.primary_muscles, secondary_muscles: exercise.secondary_muscles,
  drawing: exercise.drawing, poses: exercise.poses,
  ...(exercise.drawing ? GUIDE : { instructions: [], tips: [] }),
});

/** The gym's API, in memory, behind `fetch`. */
export function gymServer(start: { routines?: Routine[]; unit?: "lb" | "kg" } = {}) {
  const state = {
    routines: start.routines ?? ([] as Routine[]),
    custom: [] as ExerciseList["custom"],
    unit: start.unit ?? ("lb" as "lb" | "kg"),
    fail: null as Failure,
    /** Lets this many changes through; the next one finds no connection. */
    failAfter: null as number | null,
    guideFails: false,
    withoutGuide: false,
    progress: { weeks: [], records: [] } as Progress,
    exerciseProgress: { measured_by: "weight", sessions: [], records: [] } as ExerciseProgress,
    calls: [] as { method: string; path: string; body: unknown }[],
    api: sessionApi(),
  };
  const named = (line: { exercise_key: string | null; custom_exercise_id: string | null }) => {
    const known = CATALOG.find((e) => e.key === line.exercise_key)
      ?? state.custom.find((e) => e.id === line.custom_exercise_id)!;
    return { name: known.name, measure: known.measure, equipment: known.equipment };
  };

  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const path = url.replace("/api/proxy/me/hub/gym", "");
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    state.calls.push({ method, path, body });
    if (path.startsWith("/sessions")) return state.api.answer(method, path, body);
    if (method !== "GET" && state.failAfter !== null) {
      state.failAfter -= 1;
      if (state.failAfter < 0) {
        state.failAfter = null;
        throw new TypeError("Failed to fetch");
      }
    }
    if (method !== "GET" && state.fail) {
      if (state.fail === "offline") throw new TypeError("Failed to fetch");
      return Response.json(state.fail, { status: state.fail.status });
    }
    if (path === "/settings") {
      if (method === "PUT") state.unit = body.weight_unit;
      return Response.json({ weight_unit: state.unit });
    }
    if (path === "/exercises") {
      if (method === "GET") return Response.json({ catalog: CATALOG, custom: state.custom });
      const made = { secondary_muscles: [], ...body, id: `own-${state.custom.length + 1}` };
      state.custom = [...state.custom, made];
      return Response.json(made, { status: 201 });
    }
    if (path.startsWith("/progress")) return Response.json(state.progress);
    if (path.endsWith("/progress")) return Response.json(state.exerciseProgress);
    if (path.startsWith("/exercises/") && method === "GET") {
      const ref = decodeURIComponent(path.split("/")[2]);
      if (state.guideFails) return Response.json({ type: "internal_error", title: "Error" }, { status: 500 });
      const known = CATALOG.find((e) => e.key === ref);
      if (known) {
        return Response.json({ ...cardOf(known), ...(state.withoutGuide ? { instructions: [], tips: [] } : {}) });
      }
      const own = state.custom.find((e) => e.id === ref);
      if (!own) return Response.json({ type: "not_found", title: "No existe" }, { status: 404 });
      return Response.json({
        exercise_key: null, custom_exercise_id: own.id, name: own.name, measure: own.measure,
        equipment: own.equipment, primary_muscles: [own.primary_muscle],
        secondary_muscles: own.secondary_muscles, drawing: null, poses: 0, instructions: [], tips: [],
      } satisfies ExerciseCard);
    }
    if (path.startsWith("/exercises/")) {
      const id = path.split("/")[2];
      if (method === "DELETE") {
        state.custom = state.custom.filter((e) => e.id !== id);
        return new Response(null, { status: 204 });
      }
      state.custom = state.custom.map((e) => (e.id === id ? { ...e, ...body } : e));
      return Response.json(state.custom.find((e) => e.id === id));
    }
    if (path === "/routines") return Response.json(state.routines);
    const id = path.split("/")[2];
    const others = state.routines.filter((r) => r.id !== id);
    if (method === "DELETE") {
      state.routines = others;
      return new Response(null, { status: 204 });
    }
    const routine: Routine = {
      ...body, id, exercises: body.exercises.map((line: never) => ({ ...(line as object), ...named(line) })),
    };
    state.routines = [...others, routine];
    return Response.json(routine);
  });
  return state;
}

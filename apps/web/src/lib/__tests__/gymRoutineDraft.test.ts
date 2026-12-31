import { describe, expect, it } from "vitest";

import type { ExerciseOption } from "../gym/exercises";
import {
  addExercises, checkDraft, duplicateLine, editLine, emptyDraft, lineSummary, moveLine, removeLine,
  toDraft, toRequest, type Routine,
} from "../gym/routineDraft";

const option = (n: number, measure: "reps" | "time" = "reps"): ExerciseOption => ({
  id: `k${n}`, exerciseKey: `k${n}`, customExerciseId: null, name: `Ejercicio ${n}`, nameEn: null,
  aliases: [], muscles: ["chest"], secondaryMuscles: [], equipment: "dumbbell", category: "strength",
  measure, drawing: null, poses: 0,
});

const saved: Routine = {
  id: "r1", name: "Empuje", weekday: 0, notes: "Suave",
  exercises: [
    {
      exercise_key: "k1", custom_exercise_id: null, name: "Ejercicio 1", measure: "reps",
      equipment: "dumbbell", sets: 4, target_min: 8, target_max: 12, rir_min: 1, rir_max: 2,
      failure_sets: 1, rest_seconds: 90, start_weight_g: 7938, note: "Codos quietos",
    },
    {
      exercise_key: null, custom_exercise_id: "c1", name: "Plancha", measure: "time",
      equipment: "body_only", sets: 3, target_min: 30, target_max: 30, rir_min: null, rir_max: null,
      failure_sets: 0, rest_seconds: null, start_weight_g: null, note: null,
    },
  ],
};

const names = (draft: { lines: { name: string }[] }) => draft.lines.map((l) => l.name);

describe("a routine being edited", () => {
  it("is sent back as it came when nothing changes", () => {
    // In the other unit too: rounding is for showing.
    for (const unit of ["lb", "kg"] as const) {
      const sent = toRequest(toDraft(saved, unit), unit);
      expect(saved).toMatchObject(sent);
      expect(Object.keys(sent.exercises[0])).toHaveLength(11);
    }
  });

  it("adds several exercises at once, in the order they were chosen", () => {
    const draft = addExercises(emptyDraft(2), [option(3), option(1)]);
    expect(draft.weekday).toBe(2);
    expect(names(draft)).toEqual(["Ejercicio 3", "Ejercicio 1"]);
    expect(new Set(draft.lines.map((l) => l.id)).size).toBe(2);
  });

  it("moves, duplicates and removes", () => {
    let draft = addExercises(emptyDraft(null), [option(1), option(2), option(3)]);
    draft = moveLine(draft, draft.lines[2].id, -1);
    expect(names(draft)).toEqual(["Ejercicio 1", "Ejercicio 3", "Ejercicio 2"]);
    expect(moveLine(draft, draft.lines[0].id, -1)).toEqual(draft);
    draft = duplicateLine(draft, draft.lines[0].id);
    expect(names(draft)).toEqual(["Ejercicio 1", "Ejercicio 1", "Ejercicio 3", "Ejercicio 2"]);
    expect(draft.lines[0].id).not.toBe(draft.lines[1].id);
    draft = removeLine(draft, draft.lines[0].id);
    expect(names(draft)).toEqual(["Ejercicio 1", "Ejercicio 3", "Ejercicio 2"]);
  });

  it("reads one end of a range as the whole of it", () => {
    let draft = addExercises({ ...emptyDraft(null), name: "A" }, [option(1)]);
    draft = editLine(draft, draft.lines[0].id, { targetMax: "10", rirMin: "2", weight: "17,5" });
    expect(toRequest(draft, "lb").exercises[0]).toMatchObject({
      target_min: 10, target_max: 10, rir_min: 2, rir_max: 2, start_weight_g: 7938,
    });
  });

  it("says what is wrong, where", () => {
    let draft = addExercises(emptyDraft(null), [option(1)]);
    draft = editLine(draft, draft.lines[0].id, {
      sets: "2", failureSets: "3", targetMin: "12", targetMax: "8", weight: "mucho",
      rirMin: "11", restSeconds: "1,5",
    });
    const { name, lines } = checkDraft(draft, "lb");
    expect(name).toBe("Escribe un nombre");
    expect(Object.keys(lines[draft.lines[0].id]).sort()).toEqual([
      "failureSets", "restSeconds", "rir", "target", "weight",
    ]);
    expect(checkDraft(toDraft(saved, "lb"), "lb")).toEqual({ lines: {} });
  });

  it("sums a line up", () => {
    const [press, plank] = toDraft(saved, "lb").lines;
    expect(lineSummary(press, "lb")).toBe("4 × 8–12 · RIR 1–2 · 1 al fallo · 17,5 lb");
    expect(lineSummary(plank, "lb")).toBe("3 × 30 seg");
  });
});

import { describe, expect, it } from "vitest";

import { planned, PLANK, routineLine, routineOf } from "@/test/gymSession";

import type { ExerciseOption } from "../gym/exercises";
import {
  addExercises, addSet, checkDraft, duplicateLine, editLine, editSet, emptyDraft, lineSummary,
  moveLine, readGoal, removeLine, removeSet, toDraft, toRequest,
} from "../gym/routineDraft";

const option = (n: number, measure: "reps" | "time" = "reps"): ExerciseOption => ({
  id: `k${n}`, exerciseKey: `k${n}`, customExerciseId: null, name: `Ejercicio ${n}`, nameEn: null,
  aliases: [], muscles: ["chest"], secondaryMuscles: [], equipment: "dumbbell", category: "strength",
  measure, drawing: null, poses: 0,
});

const saved = routineOf(
  routineLine({
    equipment: "dumbbell", note: "Codos quietos",
    planned_sets: [
      planned({ kind: "warmup", target_min: 15, target_max: 15, weight_g: 4536 }),
      planned({ weight_g: 7938 }),
      planned({ target_min: 6, target_max: 8, weight_g: 9072, to_failure: true }),
    ],
  }),
  routineLine({
    ...PLANK, rir_min: null, rir_max: null, rest_seconds: null,
    planned_sets: Array(3).fill(planned({ target_min: 30, target_max: 30, weight_g: null })),
  }),
);

const names = (draft: { lines: { name: string }[] }) => draft.lines.map((l) => l.name);

describe("a routine being edited", () => {
  it("is sent back as it came when nothing changes", () => {
    // In the other unit too: rounding is for showing.
    for (const unit of ["lb", "kg"] as const) {
      const sent = toRequest(toDraft(saved, unit), unit);
      expect(saved).toMatchObject(sent);
      expect(Object.keys(sent.exercises[0])).toEqual([
        "exercise_key", "custom_exercise_id", "planned_sets", "rir_min", "rir_max", "rest_seconds", "note",
      ]);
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

  it("changes one set without changing the others", () => {
    const draft = toDraft(saved, "lb");
    const [line] = draft.lines;
    const next = editSet(draft, line.id, line.sets[1].id, { weight: "50", goal: "10" });
    expect(toRequest(next, "lb").exercises[0].planned_sets).toEqual([
      saved.exercises[0].planned_sets[0],
      { kind: "working", target_min: 10, target_max: 10, weight_g: 22680, to_failure: false },
      saved.exercises[0].planned_sets[2],
    ]);
  });

  it("adds a set like the one before, and takes one away", () => {
    let draft = toDraft(saved, "lb");
    const [line] = draft.lines;
    draft = addSet(draft, line.id);
    const { planned_sets: sets } = toRequest(draft, "lb").exercises[0];
    expect(sets).toHaveLength(4);
    expect(sets[3]).toEqual(sets[2]);
    expect(new Set(draft.lines[0].sets.map((one) => one.id)).size).toBe(4);
    draft = removeSet(draft, line.id, line.sets[0].id);
    expect(draft.lines[0].sets.map((one) => one.kind)).toEqual(["working", "working", "working"]);
  });

  it.each([
    ["8-10", [8, 10]], ["10", [10, 10]], [" 8 – 10 ", [8, 10]], ["8 a 10", [8, 10]],
    // The number pad of an iPhone has a comma and no dash.
    ["8,10", [8, 10]], ["8 10", [8, 10]], ["", [null, null]],
    ["10-8", undefined], ["ocho", undefined], ["8-", undefined], ["0", undefined], ["7201", undefined],
  ])("reads the reps %j", (text, goal) => expect(readGoal(text)).toEqual(goal));

  it("reads one end of the RIR as the whole of it", () => {
    let draft = addExercises({ ...emptyDraft(null), name: "A" }, [option(1)]);
    draft = editLine(draft, draft.lines[0].id, { rirMin: "2" });
    expect(toRequest(draft, "lb").exercises[0]).toMatchObject({ rir_min: 2, rir_max: 2 });
  });

  it("says what is wrong, where", () => {
    let draft = addExercises(emptyDraft(null), [option(1)]);
    const [line] = draft.lines;
    draft = editSet(draft, line.id, line.sets[1].id, { goal: "12-8", weight: "mucho" });
    draft = editLine(draft, line.id, { rirMin: "11", restSeconds: "1,5" });
    const { name, lines } = checkDraft(draft, "lb");
    expect(name).toBe("Escribe un nombre");
    expect(Object.keys(lines[line.id]).sort()).toEqual(["bySet", "restSeconds", "rir"]);
    expect(lines[line.id].bySet).toEqual({
      [line.sets[1].id]: { goal: "Escribe 8-10 o 10", weight: "Escribe un peso como 17,5" },
    });
    expect(checkDraft(toDraft(saved, "lb"), "lb")).toEqual({ lines: {} });
  });

  it("sums a line up", () => {
    const [press, plank] = toDraft(saved, "lb").lines;
    expect(lineSummary(press, "lb")).toBe("3 series · 6–15 reps · RIR 1–2 · 1 al fallo · 10–20 lb");
    expect(lineSummary(plank, "lb")).toBe("3 × 30 seg");
    const [even] = toDraft(routineOf(routineLine()), "lb").lines;
    expect(lineSummary(even, "lb")).toBe("3 × 8–12 · RIR 1–2 · 1 al fallo · 45 lb");
  });
});

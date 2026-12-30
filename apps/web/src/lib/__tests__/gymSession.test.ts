import { describe, expect, it } from "vitest";

import { apiLine, apiSession, apiSet, lastTime, PLANK, routineLine, routineOf } from "@/test/gymSession";

import { platesPerSide, platesText } from "../gym/plates";
import { clockText, secondsLeft } from "../gym/rest";
import {
  absorb, addLines, addSet, countSets, durationText, editSet, fromApi, goalText, resumeLine,
  setsText, skipLine, startFree, startRoutine, swapLine, toBody, type Exercise,
} from "../gym/session";
import { stepWeight, WEIGHT_STEPS } from "../gym/weight";

const NOW = new Date("2026-12-30T23:00:00.000Z");
const CURL: Exercise = {
  exercise_key: "Curl", custom_exercise_id: null, name: "Curl", measure: "reps", equipment: "dumbbell",
};
const start = (...lines: Parameters<typeof routineOf>) => startRoutine("s1", routineOf(...lines), NOW);

describe("starting a session", () => {
  it("copies the plan and fills each set with the one of the last time", () => {
    const session = start(
      routineLine({
        note: "Pies firmes",
        last_time: lastTime(
          apiSet({ kind: "warmup", weight_g: 9072, reps: 15 }),
          apiSet({ weight_g: 22680, reps: 10, rir: 2 }),
          apiSet({ weight_g: 24948, reps: 8, rir: 1 }),
        ),
      }),
    );
    expect(session).toMatchObject({
      id: "s1", routineId: "r1", name: "Empuje", startedAt: NOW.toISOString(), finishedAt: null,
    });
    const [line] = session.lines;
    expect(line).toMatchObject({
      target_sets: 3, target_min: 8, target_max: 12, rest_seconds: 90, note: "Pies firmes",
    });
    // Three planned, two last time: the third repeats the last one.
    expect(line.sets.map((s) => [s.kind, s.weight_g, s.reps, s.rir, s.done])).toEqual([
      ["working", 22680, 10, 2, false],
      ["working", 24948, 8, 1, false],
      ["working", 24948, 8, 1, false],
    ]);
  });

  it("starts from the plan the first time, in seconds when it is timed", () => {
    const [press, plank] = start(
      routineLine({ sets: 1 }),
      routineLine({ ...PLANK, sets: 1, target_min: 30, target_max: 45, start_weight_g: null }),
    ).lines;
    expect(press.sets[0]).toMatchObject({ weight_g: 20412, reps: 8, seconds: null });
    expect(plank.sets[0]).toMatchObject({ weight_g: null, reps: null, seconds: 30 });
  });

  it("can be free, without a routine", () => {
    expect(startFree("s1", NOW)).toMatchObject({ routineId: null, name: "Entrenamiento libre", lines: [] });
  });
});

describe("what is sent", () => {
  it("gives back what the API said, with nothing of its own", () => {
    const sent = apiSession({ exercises: [apiLine({ sets: [apiSet(), apiSet({ done: false })] })] });
    const line: Record<string, unknown> = { ...sent.exercises[0] };
    for (const own of ["name", "measure", "equipment", "last_time", "estimated_1rm_g"]) delete line[own];
    expect(toBody(fromApi(sent))).toEqual({
      routine_id: "r1", name: "Empuje", started_at: sent.started_at, finished_at: null, notes: null,
      exercises: [line],
    });
  });
});

describe("changing it", () => {
  const session = start(routineLine(), routineLine({ ...PLANK }));
  const [press, plank] = session.lines;

  it("edits one set and leaves the rest alone", () => {
    const next = editSet(session, press.id, press.sets[1].id, { done: true, weight_g: 1000 });
    expect(next.lines[0].sets.map((s) => s.done)).toEqual([false, true, false]);
    expect(next.lines[1]).toBe(plank);
    expect(countSets(next)).toEqual({ done: 1, total: 6 });
  });

  it("adds a set like the last one, still to do", () => {
    const done = editSet(session, press.id, press.sets[2].id, { done: true, weight_g: 5000, reps: 6 });
    const sets = addSet(done, press.id).lines[0].sets;
    expect(sets).toHaveLength(4);
    expect(sets[3]).toMatchObject({ weight_g: 5000, reps: 6, done: false, kind: "working" });
    expect(new Set(sets.map((s) => s.id)).size).toBe(4);
  });

  it("skips what is left of an exercise, and takes it up again", () => {
    const skipped = skipLine(session, press.id);
    expect(skipped.lines[0].sets).toEqual([]);
    expect(resumeLine(skipped, press.id).lines[0].sets).toHaveLength(3);
    const half = skipLine(editSet(session, press.id, press.sets[0].id, { done: true }), press.id);
    expect(half.lines[0].sets.map((s) => s.done)).toEqual([true]);
  });

  it("swaps an exercise, with the last time of the new one", () => {
    const [line] = swapLine(session, press.id, CURL, lastTime(apiSet({ weight_g: 6804, reps: 12 }))).lines;
    expect(line).toMatchObject({ exercise_key: "Curl", name: "Curl", target_sets: 3, target_min: 8 });
    expect(line.sets.map((s) => [s.weight_g, s.reps])).toEqual([[6804, 12], [6804, 12], [6804, 12]]);
  });

  it("does not take one exercise's weight, note or done sets to another", () => {
    const noted = {
      ...session, lines: session.lines.map((l) => ({ ...l, note: "Pies firmes" })),
    };
    const done = editSet(noted, press.id, press.sets[0].id, { done: true });
    const { lines } = swapLine(done, press.id, CURL, null);
    expect(lines.map((l) => l.exercise_key)).toEqual(["Bench", "Curl", "Plank"]);
    expect(lines[0].sets.map((s) => s.done)).toEqual([true]);
    expect(lines[1].sets.map((s) => [s.weight_g, s.reps, s.done])).toEqual([[null, null, false], [null, null, false]]);
    expect(lines[1].note).toBeNull();
  });

  it("drops a goal in reps for an exercise in seconds", () => {
    const timed: Exercise = { ...CURL, ...PLANK };
    expect(swapLine(session, press.id, timed, null).lines[0]).toMatchObject({
      target_sets: 3, target_min: null, target_max: null, rir_min: null, rir_max: null,
    });
  });

  it("adds exercises without a goal", () => {
    const line = addLines(session, [{ exercise: CURL, lastTime: null }]).lines[2];
    expect(line).toMatchObject({ name: "Curl", target_sets: null, target_min: null, rest_seconds: null });
    expect(line.sets).toHaveLength(3);
  });
});

describe("what the API knows and this device did not", () => {
  it("shows the last time and fills only the sets nobody touched", () => {
    const local = addLines(startFree("s1", NOW), [{ exercise: CURL, lastTime: null }]);
    const [line] = local.lines;
    const typed = editSet(local, line.id, line.sets[0].id, { reps: 5 });
    const answer = apiSession({
      exercises: [apiLine({ ...CURL, last_time: lastTime(apiSet({ weight_g: 6804, reps: 12 })) })],
    });
    const [after] = absorb(typed, answer).lines;
    expect(after.last_time?.sets).toHaveLength(1);
    expect(after.sets.map((s) => [s.weight_g, s.reps])).toEqual([[null, 5], [6804, 12], [6804, 12]]);
    expect(after.id).toBe(line.id);
  });

  it("does not empty again what somebody cleared", () => {
    const answer = apiSession({ exercises: [apiLine({ last_time: lastTime(apiSet()) })] });
    const known = absorb(fromApi(apiSession()), answer);
    const [line] = known.lines;
    const cleared = editSet(known, line.id, line.sets[0].id, { weight_g: null, reps: null, done: false });
    expect(absorb(cleared, answer)).toBe(cleared);
  });
});

describe("words", () => {
  it("says the goal and the sets", () => {
    const [press, plank] = start(
      routineLine(), routineLine({ ...PLANK, target_min: 30, target_max: 30, rir_min: null, rir_max: null, failure_sets: 0 }),
    ).lines;
    expect(goalText(press)).toBe("3 × 8–12 · RIR 1–2 · 1 al fallo");
    expect(goalText(plank)).toBe("3 × 30 seg");
    expect(goalText({ ...press, target_sets: null })).toBe("");
    expect(setsText([apiSet(), apiSet({ weight_g: null, reps: 12 }), apiSet({ weight_g: null, reps: null, seconds: 40 })], "lb"))
      .toBe("45 × 8 · 12 reps · 40 seg");
  });

  it.each([
    [0, "0 min"], [59, "0 min"], [47 * 60, "47 min"], [60 * 60, "1 h"], [65 * 60, "1 h 5 min"],
  ])("says a duration of %i seconds", (seconds, text) => {
    expect(durationText(NOW.toISOString(), new Date(+NOW + seconds * 1000).toISOString())).toBe(text);
  });
});

describe("rest", () => {
  it("is what is left until its end, however long the page slept", () => {
    const until = +NOW + 90_000;
    expect(secondsLeft(until, +NOW)).toBe(90);
    expect(secondsLeft(until, +NOW + 60_000)).toBe(30);
    expect(secondsLeft(until, +NOW + 89_100)).toBe(1);
    expect(secondsLeft(until, +NOW + 200_000)).toBe(0);
    expect(clockText(90)).toBe("1:30");
    expect(clockText(5)).toBe("0:05");
  });
});

describe("weights", () => {
  it("steps in the unit on screen, without drifting", () => {
    expect(WEIGHT_STEPS).toEqual({ lb: [2.5, 5], kg: [1.25, 2.5] });
    expect(stepWeight(7938, 2.5, "lb")).toBe(9072); // 17,5 → 20
    let grams: number | null = 20412;
    for (let i = 0; i < 40; i++) grams = stepWeight(grams, 2.5, "lb");
    expect(grams).toBe(65771); // 45 + 100 = 145 lb
    expect(stepWeight(20000, -1.25, "kg")).toBe(18750);
    expect(stepWeight(null, 5, "lb")).toBe(2268);
    expect(stepWeight(1000, -2.5, "kg")).toBe(0);
    expect(stepWeight(2_000_000, 2.5, "kg")).toBe(2_000_000);
  });

  it.each([
    [135, "lb", "45"], [185, "lb", "45 + 25"], [190, "lb", "45 + 25 + 2,5"], [315, "lb", "45 + 45 + 45"],
    [45, "lb", "Solo la barra"], [40, "lb", "Menos que la barra (45 lb)"],
    [137, "lb", "45, y falta 1 lb"],
    [20, "kg", "Solo la barra"], [62.5, "kg", "20 + 1,25"], [100, "kg", "25 + 15"], [10, "kg", "Menos que la barra (20 kg)"],
  ] as const)("says the plates of %s %s", (weight, unit, text) => {
    const grams = Math.round(weight * (unit === "lb" ? 453.59237 : 1000));
    expect(platesText(platesPerSide(grams, unit), unit)).toBe(text);
  });
});

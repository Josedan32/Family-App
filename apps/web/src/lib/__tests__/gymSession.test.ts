import { describe, expect, it } from "vitest";

import { apiLine, apiSession, apiSet, lastTime, PLANK, planned, routineLine, routineOf } from "@/test/gymSession";

import { platesPerSide, platesText } from "../gym/plates";
import { addTime, clockText, pause, resume, run, secondsLeft, stop } from "../gym/rest";
import {
  absorb, addLines, addSet, countSets, durationText, editSet, fromApi, goalText, lastSet,
  resumeLine, setGoalText, setsText, skipLine, startFree, startRoutine, swapLine, toBody, type Exercise,
} from "../gym/session";
import { stepWeight, WEIGHT_STEPS } from "../gym/weight";

const NOW = new Date("2026-12-30T23:00:00.000Z");
const CURL: Exercise = {
  exercise_key: "Curl", custom_exercise_id: null, name: "Curl", measure: "reps", equipment: "dumbbell",
};
const start = (...lines: Parameters<typeof routineOf>) => startRoutine("s1", routineOf(...lines), NOW);

describe("starting a session", () => {
  it("copies each set of the plan and fills it with the same one of the last time", () => {
    const session = start(
      routineLine({
        note: "Pies firmes",
        planned_sets: [
          planned({ kind: "warmup", target_min: 15, target_max: 15, weight_g: 9072 }),
          planned(),
          planned({ target_min: 6, target_max: 8, weight_g: 22680 }),
          planned({ target_min: 6, target_max: 6, weight_g: 27216, to_failure: true }),
        ],
        last_time: lastTime(
          apiSet({ kind: "warmup", weight_g: 11340, reps: 14 }),
          apiSet({ weight_g: 22680, reps: 10, rir: 2 }),
          apiSet({ weight_g: 24948, reps: 7 }),
        ),
      }),
    );
    expect(session).toMatchObject({
      id: "s1", routineId: "r1", name: "Empuje", startedAt: NOW.toISOString(), finishedAt: null,
    });
    const [line] = session.lines;
    expect(line).toMatchObject({ rir_min: 1, rir_max: 2, rest_seconds: 90, note: "Pies firmes", skipped: false });
    // The third working one was not done the last time: the plan fills it.
    expect(line.sets.map((s) => [s.kind, s.weight_g, s.reps])).toEqual([
      ["warmup", 11340, 14], ["working", 22680, 10], ["working", 24948, 7], ["working", 27216, 6],
    ]);
    expect(line.sets.map((s) => [s.target_min, s.target_max, s.to_failure])).toEqual([
      [15, 15, false], [8, 12, false], [6, 8, false], [6, 6, true],
    ]);
    // The RIR is not on the row, so nothing is noted that nobody saw.
    expect(line.sets.every((s) => s.rir === null && !s.done)).toBe(true);
    expect(line.sets.map((s) => lastSet(line, s)?.weight_g ?? null)).toEqual([11340, 22680, 24948, null]);
  });

  it("starts from the plan the first time, in seconds when it is timed", () => {
    const [press, plank] = start(
      routineLine({ planned_sets: [planned(), planned({ weight_g: 22680 })] }),
      routineLine({ ...PLANK, planned_sets: [planned({ target_min: 30, target_max: 45, weight_g: null })] }),
    ).lines;
    expect(press.sets.map((s) => [s.weight_g, s.reps, s.seconds])).toEqual([[20412, 8, null], [22680, 8, null]]);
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

  it("adds a set like the one before, still to do", () => {
    const done = editSet(session, press.id, press.sets[2].id, {
      done: true, weight_g: 5000, reps: 6, rir: 1, kind: "drop",
    });
    const sets = addSet(done, press.id).lines[0].sets;
    expect(sets).toHaveLength(4);
    expect(sets[3]).toMatchObject({
      weight_g: 5000, reps: 6, rir: null, done: false, kind: "drop", target_min: 8, to_failure: true,
    });
    expect(new Set(sets.map((s) => s.id)).size).toBe(4);
  });

  it("skips what is left of an exercise, and takes it up again as it was", () => {
    const changed = editSet(session, press.id, press.sets[1].id, { weight_g: 5000 });
    const half = editSet(changed, press.id, press.sets[0].id, { done: true });
    const skipped = skipLine(half, press.id);
    expect(countSets(half)).toEqual({ done: 1, total: 6 });
    expect(countSets(skipped)).toEqual({ done: 1, total: 4 });
    expect(resumeLine(skipped, press.id)).toEqual(half);
  });

  it("swaps an exercise, with the last time of the new one and the goals of the old", () => {
    const [line] = swapLine(session, press.id, CURL, lastTime(apiSet({ weight_g: 6804, reps: 12 }))).lines;
    expect(line).toMatchObject({ exercise_key: "Curl", name: "Curl", rir_min: 1 });
    expect(line.sets.map((s) => [s.weight_g, s.reps, s.target_min])).toEqual([
      [6804, 12, 8], [null, 8, 8], [null, 8, 8],
    ]);
  });

  it("does not take one exercise's weight, note or done sets to another", () => {
    const noted = {
      ...session, lines: session.lines.map((l) => ({ ...l, note: "Pies firmes" })),
    };
    const done = editSet(noted, press.id, press.sets[0].id, { done: true });
    const { lines } = swapLine(done, press.id, CURL, null);
    expect(lines.map((l) => l.exercise_key)).toEqual(["Bench", "Curl", "Plank"]);
    expect(lines[0].sets.map((s) => s.done)).toEqual([true]);
    expect(lines[1].sets.map((s) => [s.weight_g, s.done])).toEqual([[null, false], [null, false]]);
    expect(lines[1].note).toBeNull();
  });

  it("drops a goal in reps for an exercise in seconds", () => {
    const [line] = swapLine(session, press.id, { ...CURL, ...PLANK }, null).lines;
    expect(line).toMatchObject({ rir_min: null, rir_max: null });
    expect(line.sets.map((s) => [s.target_min, s.target_max, s.reps, s.seconds])).toEqual(
      Array(3).fill([null, null, null, null]),
    );
  });

  it("adds exercises without a goal", () => {
    const line = addLines(session, [{ exercise: CURL, lastTime: null }]).lines[2];
    expect(line).toMatchObject({ name: "Curl", rest_seconds: null, skipped: false });
    expect(line.sets[0]).toMatchObject({ target_min: null, target_max: null, to_failure: false });
    expect(line.sets).toHaveLength(3);
  });
});

describe("what the API knows and this device did not", () => {
  it("shows the last time and fills only the sets nobody touched", () => {
    const local = addLines(startFree("s1", NOW), [{ exercise: CURL, lastTime: null }]);
    const [line] = local.lines;
    const typed = editSet(local, line.id, line.sets[0].id, { reps: 5 });
    const [other] = absorb(local, apiSession({ exercises: [apiLine({ ...CURL, last_time: lastTime(apiSet({ weight_g: 6804, reps: 12 })) })] })).lines;
    expect(other.sets.map((s) => [s.weight_g, s.reps])).toEqual([[6804, 12], [null, null], [null, null]]);
    const answer = apiSession({
      exercises: [apiLine({ ...CURL, last_time: lastTime(apiSet({ weight_g: 6804, reps: 12 })) })],
    });
    const [after] = absorb(typed, answer).lines;
    expect(after.last_time?.sets).toHaveLength(1);
    expect(after.sets.map((s) => [s.weight_g, s.reps])).toEqual([[null, 5], [null, null], [null, null]]);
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
  it("says the goals and the sets", () => {
    const [press, plank] = start(
      routineLine(),
      routineLine({
        ...PLANK, rir_min: null, rir_max: null, rest_seconds: null,
        planned_sets: [planned({ target_min: 30, target_max: 30 }), planned({ target_min: null, target_max: null })],
      }),
    ).lines;
    expect(goalText(press)).toBe("RIR 1–2 · Descanso 1:30");
    expect(goalText(plank)).toBe("");
    expect(setGoalText(press.sets[0], false)).toBe("8–12");
    expect(setGoalText(press.sets[2], false)).toBe("8–12 al fallo");
    expect(plank.sets.map((s) => setGoalText(s, true))).toEqual(["30 seg", ""]);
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

describe("the timer", () => {
  const now = +NOW;

  it("stops the clock while paused and goes on from there", () => {
    const paused = pause(run(90, now, "l1"), now + 30_000);
    expect(paused).toMatchObject({ seconds: 90, until: null, left: 60, lineId: "l1" });
    expect(resume(paused, now + 500_000)).toMatchObject({ until: now + 560_000, left: null });
  });

  it("adds time, running or paused, without changing the time chosen", () => {
    const running = addTime(run(90, now, null), 15);
    expect(running).toMatchObject({ seconds: 90, until: now + 105_000 });
    expect(addTime(pause(running, now), 15)).toMatchObject({ seconds: 90, left: 120 });
  });

  it("remembers the time once it is stopped", () => {
    expect(stop(run(120, now, "l1"))).toEqual({ seconds: 120, until: null, left: null, lineId: "l1" });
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

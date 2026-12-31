import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { BACK, FRONT } from "../gym/bodyMap/paths";
import { MUSCLE_LABEL } from "../gym/exercises";
import {
  bestLabel, bestText, chartOf, everyMuscle, setsLabel, setsLevel, weekLabel, type Best,
  type ExerciseProgress,
} from "../gym/progress";
import { timeline } from "../chartGeometry";

const LB = 453.59237;
const lb = (pounds: number) => Math.round(pounds * LB);
const best = (kind: Best["kind"], fields: Partial<Best> = {}): Best => ({
  kind, weight_g: null, reps: null, seconds: null, estimated_1rm_g: null, ...fields,
});

describe("the body map", () => {
  it("has a place for every muscle of the catalog", () => {
    const drawn = new Set([...FRONT.muscles, ...BACK.muscles].map(([muscle]) => muscle));
    expect([...drawn].sort()).toEqual(Object.keys(MUSCLE_LABEL).sort());
  });
  it("holds only outlines", () => {
    for (const side of [FRONT, BACK]) {
      for (const path of [...side.rest, ...side.muscles.flatMap(([, paths]) => paths)]) {
        expect(path).toMatch(/^[Mm][MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/);
      }
    }
  });
  it("carries the licence of its author", () => {
    const licence = readFileSync("src/lib/gym/bodyMap/LICENSE", "utf8");
    expect(licence).toContain("MIT License");
    expect(licence).toContain("Copyright (c) 2026 Melih Colpan");
  });
});

describe("what is said of a record", () => {
  it.each([
    [best("weight", { weight_g: lb(115), reps: 6 }), "Peso más alto", "115 lb × 6"],
    [best("one_rep_max", { weight_g: lb(115), reps: 6, estimated_1rm_g: lb(138) }), "1RM estimado", "138 lb"],
    [best("reps", { weight_g: lb(90), reps: 10 }), "Más reps con el mismo peso", "90 lb × 10"],
    [best("reps", { reps: 14 }), "Más reps", "14 reps"],
    [best("seconds", { seconds: 75 }), "Más tiempo", "75 seg"],
    [best("seconds", { seconds: 75, weight_g: lb(10) }), "Más tiempo", "75 seg con 10 lb"],
  ])("%j", (record, label, text) => {
    expect(bestLabel(record)).toBe(label);
    expect(bestText(record, "lb")).toBe(text);
  });
  it("changes with the unit", () => {
    expect(bestText(best("weight", { weight_g: 60_000, reps: 6 }), "kg")).toBe("60 kg × 6");
    expect(bestText(best("weight", { weight_g: 60_000, reps: 6 }), "lb")).toBe("132,28 lb × 6");
  });
});

describe("sets of a muscle", () => {
  it.each([[0, "0 series"], [0.5, "0,5 series"], [1, "1 serie"], [10.5, "10,5 series"]])(
    "%d is %s", (sets, text) => expect(setsLabel(sets)).toBe(text),
  );
  it.each([[0, 0], [0.5, 1], [4.5, 1], [5, 2], [9.5, 2], [10, 3], [14.5, 3], [15, 4], [40, 4]])(
    "%d sets are of level %d", (sets, level) => expect(setsLevel(sets)).toBe(level),
  );
  it("lists every muscle, the trained ones first as they came", () => {
    const all = everyMuscle([{ muscle: "triceps", sets: 4 }, { muscle: "chest", sets: 1.5 }]);
    expect(all).toHaveLength(17);
    expect(all.slice(0, 3)).toEqual([
      { muscle: "triceps", sets: 4 }, { muscle: "chest", sets: 1.5 }, { muscle: "abdominals", sets: 0 },
    ]);
  });
  it("names a week by its Monday and its Sunday", () => {
    expect(weekLabel("2026-12-28")).toBe("28 dic 2026 – 3 ene 2027");
    expect(weekLabel("2026-12-07")).toBe("7 dic – 13 dic 2026");
  });
});

const time = (day: string, weight: number | null, reps: number, oneRepMax: number | null) => ({
  session_id: day, performed_on: day, best: { weight_g: weight, reps, seconds: null },
  estimated_1rm_g: oneRepMax, sets: [],
});
const progress = (
  measured_by: ExerciseProgress["measured_by"], ...sessions: ExerciseProgress["sessions"]
): ExerciseProgress => ({ measured_by, sessions, records: [] });

describe("what is charted", () => {
  const weighted = progress("weight",
    time("2026-12-01", 40_000, 8, 50_667), time("2026-12-08", 30_000, 15, null), time("2026-12-15", 45_000, 6, 54_000));

  it("leaves out the times without an estimate", () => {
    expect(chartOf(weighted, "one_rep_max")).toEqual([
      { day: "2026-12-01", value: 50_667 }, { day: "2026-12-15", value: 54_000 },
    ]);
    expect(chartOf(weighted, "best").map(({ value }) => value)).toEqual([40_000, 30_000, 45_000]);
  });
  it("follows the reps without weight, and the seconds of a timed one", () => {
    expect(chartOf(progress("reps", time("2026-12-01", null, 9, null)), "best")).toEqual([
      { day: "2026-12-01", value: 9 },
    ]);
    const hold = { ...time("2026-12-01", null, 0, null), best: { weight_g: null, reps: null, seconds: 40 } };
    expect(chartOf(progress("seconds", hold), "best")[0].value).toBe(40);
  });
});

describe("timeline", () => {
  it("gives each point its place in time, between the lowest and the highest", () => {
    expect(timeline([
      { day: "2026-12-01", value: 40 }, { day: "2026-12-02", value: 60 }, { day: "2026-12-11", value: 50 },
    ], 100)).toEqual([{ x: 0, y: 100 }, { x: 10, y: 0 }, { x: 100, y: 50 }]);
  });
  it("draws what never changed in the middle, and one day alone in the centre", () => {
    expect(timeline([{ day: "2026-12-01", value: 40 }, { day: "2026-12-01", value: 40 }], 100))
      .toEqual([{ x: 50, y: 50 }, { x: 50, y: 50 }]);
  });
});

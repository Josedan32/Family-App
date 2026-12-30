import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { filterExercises, searchExercises, toOptions, type ExerciseList } from "../gym/exercises";

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), "../api/src/family_api/data/exercises.json"), "utf8"),
) as ExerciseList["catalog"];
const mine: ExerciseList["custom"] = [
  {
    id: "c1", name: "Remo de la abuela", primary_muscle: "middle_back", secondary_muscles: [],
    equipment: "other", measure: "reps",
  },
];
const all = toOptions({ catalog, custom: mine });
const firstFive = (query: string) =>
  searchExercises(all, query).slice(0, 5).map((e) => e.exerciseKey);

describe("searching exercises", () => {
  it.each([
    ["jalon", "Wide-Grip_Lat_Pulldown"],
    ["press banca", "Barbell_Bench_Press_-_Medium_Grip"],
    ["gemelos", "Standing_Calf_Raises"],
    ["hip thrust", "Barbell_Hip_Thrust"],
    ["Barbell Squat", "Barbell_Squat"],
    ["JALÓN", "Wide-Grip_Lat_Pulldown"],
  ])("finds %s among the first five", (query, key) => {
    expect(firstFive(query)).toContain(key);
  });

  it("shows only calf exercises first for gemelos", () => {
    for (const exercise of searchExercises(all, "gemelos").slice(0, 5)) {
      expect(exercise.muscles).toContain("calves");
    }
  });

  it("finds the member's own exercises too", () => {
    expect(searchExercises(all, "abuela").map((e) => e.customExerciseId)).toEqual(["c1"]);
  });

  it("needs every word", () => {
    expect(searchExercises(all, "jalon marciano")).toEqual([]);
  });

  it("gives everything, own ones first, with nothing typed", () => {
    const found = searchExercises(all, "  ");
    expect(found).toHaveLength(all.length);
    expect(found[0].customExerciseId).toBe("c1");
    const names = found.slice(1).map((e) => e.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "es")));
  });
});

describe("filtering exercises", () => {
  it("combines muscle, equipment and type", () => {
    const found = filterExercises(all, { muscle: "chest", equipment: "barbell", category: "strength" });
    expect(found.length).toBeGreaterThan(0);
    for (const exercise of found) {
      expect(exercise.muscles[0]).toBe("chest");
      expect(exercise.equipment).toBe("barbell");
      expect(exercise.category).toBe("strength");
    }
  });

  it("keeps an own exercise, which has no type, out of a type filter only", () => {
    const own = (filters: Parameters<typeof filterExercises>[1]) =>
      filterExercises(all, filters).some((e) => e.customExerciseId);
    expect(own({ muscle: "middle_back", equipment: null, category: null })).toBe(true);
    expect(own({ muscle: null, equipment: null, category: "strength" })).toBe(false);
  });
});

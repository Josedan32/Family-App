import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ROUTINE_CSV } from "@/test/routineCsv";

import { toOptions, type ExerciseList } from "../gym/exercises";
import {
  assignDays, ImportError, importedLine, matchExercise, readFailure, readRange, readRoutines, readWeight,
} from "../gym/importRoutine";
import { lineSummary } from "../gym/routineDraft";

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), "../api/src/family_api/data/exercises.json"), "utf8"),
) as ExerciseList["catalog"];
const all = toOptions({ catalog, custom: [] });
const byKey = (key: string) => all.find((e) => e.exerciseKey === key)!;

describe("reading a routine's csv", () => {
  it("makes a routine of each day, in the order of the column", () => {
    const { routines } = readRoutines(ROUTINE_CSV);
    expect(routines.map((r) => [r.name, r.weekday, r.rows.map((row) => row.exercise)])).toEqual([
      ["Lunes", 0, ["Press banca", "Jalon al pecho", "Remo de la bisabuela"]],
      ["Jueves", 3, ["Plancha abdominal", "Remo de la bisabuela"]],
    ]);
  });

  it("finds the weekday inside a longer name, and none in two of them", () => {
    const days = (...names: string[]) =>
      readRoutines(`Día,Ejercicio\n${names.map((n) => `${n},Remo`).join("\n")}`).routines.map((r) => r.weekday);
    expect(days("MIERCOLES - Pierna", "Día 1", "Lunes y jueves")).toEqual([2, null, null]);
  });

  it("says which column is missing", () => {
    expect(() => readRoutines("Orden,Ejercicio\n1,Remo")).toThrow(new ImportError("Falta la columna Día."));
    expect(() => readRoutines("")).toThrow("El archivo está vacío.");
    expect(() => readRoutines("Día,Ejercicio\n")).toThrow("El archivo no tiene ejercicios.");
  });

  it("counts the rows it could not use", () => {
    expect(readRoutines("Día,Ejercicio,Series\nLunes,Remo,3\nLunes,,4").skipped).toBe(1);
  });
});

describe("reading its cells", () => {
  it.each([
    ["8-12", { low: 8, high: 12, seconds: false }],
    ["8 – 12 reps", { low: 8, high: 12, seconds: false }],
    ["8 a 12", { low: 8, high: 12, seconds: false }],
    ["15", { low: 15, high: 15, seconds: false }],
    ["30-45 seg", { low: 30, high: 45, seconds: true }],
    ["1 min", { low: 60, high: 60, seconds: true }],
    ["1-2", { low: 1, high: 2, seconds: false }],
    ["12-8", null], ["12 por lado", null], ["AMRAP", null], ["8+", null],
  ])("reads the range %j", (text, range) => expect(readRange(text)).toEqual(range));

  it.each([
    ["Fallo en última serie", 4, 1], ["en la ultima", 4, 1], ["en últimas 2 series", 4, 2],
    ["Fallo en las últimas dos series", 4, 2], ["en series 3 y 4", 4, 2], ["en series 2, 3 y 4", 4, 3],
    ["en todas las series", 4, 4], ["No", 4, 0], ["", 4, 0], ["-", 4, 0],
    ["en series 1 y 2", 4, null], ["en últimas 5 series", 4, null], ["a veces", 4, null],
    ["en series 3 y 4", null, null],
  ])("reads failure %j of %j sets", (text, sets, failure) =>
    expect(readFailure(text, sets)).toBe(failure));

  it.each([
    ["20lb", 9072], ["20 lbs", 9072], ["17,5 kg", 17500], ["17.5 Kilos", 17500],
    ["45lb x 2", null], ["Peso corporal", null], ["20-25 lb", null], ["dos discos", null],
  ])("reads the weight %j", (text, grams) => expect(readWeight(text, "lb")).toBe(grams));

  it("takes a bare number in the member's own unit", () => {
    expect(readWeight("20", "lb")).toBe(9072);
    expect(readWeight("20", "kg")).toBe(20000);
  });
});

describe("from a row to an exercise of the routine", () => {
  const [monday, thursday] = readRoutines(ROUTINE_CSV).routines;

  it("fills in what it understands", () => {
    const line = importedLine(monday.rows[0], byKey("Barbell_Bench_Press_-_Medium_Grip"), "lb");
    expect(lineSummary(line, "lb")).toBe("4 × 15 · RIR 0 · 2 al fallo · 38,58 lb");
    expect(line.sets.map((set) => set.savedWeight?.grams)).toEqual([17500, 17500, 17500, 17500]);
    expect(line.sets.map((set) => set.toFailure)).toEqual([false, false, true, true]);
    expect(line.note).toBe('Dice "firme"');
  });

  it("moves to the note what it does not, without making up a number", () => {
    const line = importedLine(monday.rows[2], byKey("Barbell_Squat"), "lb");
    expect(line.sets).not.toHaveLength(0);
    expect(line.sets.every((set) => set.goal === "" && set.weight === "")).toBe(true);
    expect(line.note).toBe("Repeticiones: 12 por lado\nPeso: 45lb x 2");
  });

  it("does not read seconds as repetitions, nor the other way round", () => {
    expect(lineSummary(importedLine(thursday.rows[0], byKey("Plank"), "lb"), "lb")).toBe(
      "3 × 30–45 seg · 2 al fallo",
    );
    const line = importedLine(thursday.rows[0], byKey("Barbell_Squat"), "lb");
    expect(line.sets[0].goal).toBe("");
    expect(line.note).toContain("Repeticiones: 30-45 seg");
  });

  it("leaves the sets empty when they are not a number", () => {
    const row = readRoutines("Día,Ejercicio,Series\nLunes,Remo,3-4").routines[0].rows[0];
    expect(importedLine(row, byKey("Barbell_Squat"), "lb")).toMatchObject({ sets: [], note: "Series: 3-4" });
    expect(importedLine(row, byKey("Barbell_Squat"), "lb", "4")).toMatchObject({
      sets: [{}, {}, {}, {}], note: "Series: 3-4",
    });
  });
});

describe("finding the exercise", () => {
  it.each([
    ["Press banca", "Barbell_Bench_Press_-_Medium_Grip"],
    ["Jalones al pecho", "Wide-Grip_Lat_Pulldown"],
    ["PLANCHA ABDOMINAL", "Plank"],
    ["Hip thrust con barra", "Barbell_Hip_Thrust"],
  ])("is sure of %s", (name, key) => {
    expect(matchExercise(name, all).sure?.exerciseKey).toBe(key);
  });

  it("is not sure of a name that fits several or none, and offers the closest", () => {
    const curl = matchExercise("Curl", all);
    expect(curl.sure).toBeNull();
    expect(curl.closest.length).toBeGreaterThan(1);
    expect(matchExercise("Zumba", all)).toEqual({ sure: null, closest: [] });
  });
});

describe("the day of an imported routine", () => {
  it("leaves without a day the one whose day is taken, and says so", () => {
    const { routines } = readRoutines("Día,Ejercicio\nLunes,Remo\nMartes A,Remo\nMartes B,Remo");
    const days = assignDays(routines, [{ name: "Empuje", weekday: 0 }]);
    expect(days).toEqual([
      { weekday: null, notice: "El lunes ya tiene «Empuje». Esta quedará sin día." },
      { weekday: 1, notice: null },
      { weekday: null, notice: "El martes ya tiene «Martes A». Esta quedará sin día." },
    ]);
  });
});

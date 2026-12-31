import { parseCsv } from "./csv";
import { plain, waysToSay, words, type ExerciseOption } from "./exercises";
import {
  goalField, MAX_LINES, MAX_PLANNED, newLine, newSet, WEEKDAYS, weightFields, type DraftLine,
} from "./routineDraft";
import { parseWeight, type WeightUnit } from "./weight";

/** Why a file cannot be read, in words for whoever chose it. */
export class ImportError extends Error {}

const COLUMNS = {
  day: "Día",
  order: "Orden",
  exercise: "Ejercicio",
  sets: "Series",
  target: "Repeticiones Objetivo",
  rir: "RIR",
  failure: "Fallo Objetivo",
  weight: "Peso Arranque",
  note: "Notas",
} as const;
type Column = keyof typeof COLUMNS;

export type ImportedRow = Record<Column, string>;

export interface ImportedRoutine {
  /** Its day, as the file writes it. */
  name: string;
  weekday: number | null;
  rows: ImportedRow[];
}

const MAX_NAME = 80;
const MAX_NOTE = 1000;

/** The day of the week a text names, unless it names two. */
function findWeekday(text: string): number | null {
  const said = new Set(words(text));
  const days = WEEKDAYS.flatMap((day, index) => (said.has(plain(day)) ? [index] : []));
  return days.length === 1 ? days[0] : null;
}

/** One routine for each day. Knows nothing of the catalog. */
export function readRoutines(file: string): { routines: ImportedRoutine[]; skipped: number } {
  const [header, ...lines] = parseCsv(file);
  if (!header) throw new ImportError("El archivo está vacío.");
  const titles = header.map((title) => plain(title).trim());
  const at = Object.fromEntries(
    Object.entries(COLUMNS).map(([column, title]) => [column, titles.indexOf(plain(title))]),
  ) as Record<Column, number>;
  for (const column of ["day", "exercise"] as const) {
    if (at[column] < 0) throw new ImportError(`Falta la columna ${COLUMNS[column]}.`);
  }

  const rows = lines.map(
    (cells) =>
      Object.fromEntries(
        Object.entries(at).map(([column, index]) => [column, (cells[index] ?? "").trim()]),
      ) as ImportedRow,
  );
  const named = rows.filter((row) => row.exercise);
  if (!named.length) throw new ImportError("El archivo no tiene ejercicios.");

  const days = new Map<string, ImportedRow[]>();
  for (const row of named) {
    const day = plain(row.day);
    days.set(day, [...(days.get(day) ?? []), row]);
  }
  const routines = [...days.values()].map((ofDay) => {
    const name = ofDay[0].day || "Rutina importada";
    if (ofDay.length > MAX_LINES) {
      throw new ImportError(`«${name}» tiene más de ${MAX_LINES} ejercicios.`);
    }
    // Those without a number keep their place in the file, after the rest.
    const order = (row: ImportedRow) => {
      const number = Number(row.order.replace(",", "."));
      return row.order && Number.isFinite(number) ? number : Infinity;
    };
    return {
      name: name.slice(0, MAX_NAME),
      weekday: findWeekday(name),
      rows: ofDay
        .map((row, index) => ({ row, index, order: order(row) }))
        .sort((a, b) => (a.order === b.order ? a.index - b.index : a.order - b.order))
        .map(({ row }) => row),
    };
  });
  return { routines, skipped: rows.length - named.length };
}

/** Which day each one gets: a day holds one routine, and the one already there stays. */
export function assignDays(
  routines: Pick<ImportedRoutine, "name" | "weekday">[],
  existing: { name: string; weekday: number | null }[],
): { weekday: number | null; notice: string | null }[] {
  const taken = new Map(existing.map(({ name, weekday }) => [weekday, name]));
  return routines.map(({ name, weekday }) => {
    if (weekday === null) return { weekday, notice: null };
    const other = taken.get(weekday);
    if (other === undefined) {
      taken.set(weekday, name);
      return { weekday, notice: null };
    }
    const day = WEEKDAYS[weekday].toLowerCase();
    return { weekday: null, notice: `El ${day} ya tiene «${other}». Esta quedará sin día.` };
  });
}

export interface Range {
  low: number;
  high: number;
  seconds: boolean;
}

const RANGE =
  /^(\d+)(?:\s*(?:-|–|—|a)\s*(\d+))?\s*(reps?|repeticiones|s|segs?|segundos?|min|minutos?)?\.?$/;

/** "8-12", "15", "30-45 seg". Null for anything else: half a number is a wrong one. */
export function readRange(text: string): Range | null {
  const match = RANGE.exec(plain(text).trim());
  if (!match) return null;
  const [, from, to = from, unit = ""] = match;
  const times = unit.startsWith("min") ? 60 : 1;
  const low = Number(from) * times;
  const high = Number(to) * times;
  if (low > high) return null;
  return { low, high, seconds: unit.startsWith("s") || times === 60 };
}

const COUNT: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, cinco: 5 };

/** How many of the last sets go to failure; null when it says something else. */
export function readFailure(text: string, sets: number | null): number | null {
  const said = plain(text).replace(/\s+/g, " ").trim().replace(/^(al )?fallo /, "").replace(/^en /, "");
  if (["", "-", "no", "ninguna", "sin fallo", "0"].includes(said)) return 0;
  if (/^(la )?ultima( serie)?$/.test(said)) return 1;

  let count: number | null = null;
  const last = /^(?:las )?ultimas (\d+|dos|tres|cuatro|cinco)(?: series)?$/.exec(said);
  const listed = /^(?:las? )?series? (\d+(?:(?:, ?| y |, y )\d+)*)$/.exec(said);
  if (last) count = COUNT[last[1]] ?? Number(last[1]);
  else if (/^todas( las series)?$/.test(said)) count = sets;
  else if (listed) {
    const numbers = [...new Set(listed[1].match(/\d+/g)!.map(Number))].sort((a, b) => a - b);
    // Only the last ones, with none missing: that is all a routine can say.
    const lastOnes = numbers.every((number, i) => number === (sets ?? 0) - numbers.length + 1 + i);
    count = lastOnes ? numbers.length : null;
  }
  return count !== null && count >= 1 && count <= (sets ?? 0) ? count : null;
}

/** In grams. A bare number is in the member's own unit, as when they type it. */
export function readWeight(text: string, unit: WeightUnit): number | null {
  const match = /^([\d.,]+)\s*(lbs?|libras?|kgs?|kilos?)?\.?$/.exec(plain(text).trim());
  if (!match) return null;
  const said = match[2];
  return parseWeight(match[1], said ? (said.startsWith("l") ? "lb" : "kg") : unit);
}

/** Whether the row counts time: an own exercise made from it should too. */
export function rowMeasure(row: ImportedRow): "reps" | "time" {
  return readRange(row.target)?.seconds ? "time" : "reps";
}

function readCount(text: string): number | null {
  const count = Number(/^(\d+)(?: series)?$/i.exec(text.trim())?.[1]);
  return count >= 1 && count <= MAX_PLANNED ? count : null;
}

/**
 * The row as an exercise of the routine, with its sets alike and the last ones
 * to failure. What is not understood goes to its note.
 */
export function importedLine(
  row: ImportedRow,
  exercise: ExerciseOption,
  unit: WeightUnit,
  /** How many sets, when the member had to say it. */
  typedSets?: string,
): DraftLine {
  const doubts: string[] = [];
  function understood<Value>(label: string, text: string, value: Value | null): Value | null {
    if (text && text !== "-" && value === null) doubts.push(`${label}: ${text}`);
    return value;
  }

  const written = understood("Series", row.sets, readCount(row.sets));
  const sets = typedSets === undefined ? written : readCount(typedSets);
  const range = readRange(row.target);
  const fits = range && range.seconds === (exercise.measure === "time") && range.low >= 1 && range.high <= 7200;
  const target = understood("Repeticiones", row.target, fits ? range : null);
  const reserve = readRange(row.rir);
  const rir = understood("RIR", row.rir, reserve && !reserve.seconds && reserve.high <= 10 ? reserve : null);
  const failure = understood("Fallo", row.failure, readFailure(row.failure, sets));
  const grams = understood("Peso", row.weight, readWeight(row.weight, unit));

  // What was not understood goes first, so a very long note cannot push it out.
  const note = [...doubts, row.note].filter(Boolean).join("\n");
  const alike = { goal: goalField(target?.low, target?.high), ...weightFields(grams, unit) };
  return newLine(exercise, {
    sets: Array.from({ length: sets ?? 0 }, (_, index) =>
      newSet({ ...alike, toFailure: index >= (sets ?? 0) - (failure ?? 0) }),
    ),
    rirMin: rir ? String(rir.low) : "",
    rirMax: rir ? String(rir.high) : "",
    note: note.length > MAX_NOTE ? `${note.slice(0, MAX_NOTE - 1)}…` : note,
  });
}

/** "Jalones" and "jalón" are the same word here. */
const stem = (word: string) => (word.length > 3 ? word.replace(/s$/, "").replace(/e$/, "") : word);

function likeness(name: string[], asked: string[]): number {
  let same = 0;
  for (const word of asked) {
    if (name.includes(word)) same += 1;
    else if (word.length > 3 && name.some((w) => w.length > 3 && (w.startsWith(word) || word.startsWith(w)))) {
      same += 0.7;
    }
  }
  return (2 * same) / (name.length + asked.length);
}

export interface Match {
  /** The one it is, when only one can be meant. */
  sure: ExerciseOption | null;
  /** Otherwise, the most alike, best first. */
  closest: ExerciseOption[];
}

export function matchExercise(name: string, exercises: ExerciseOption[]): Match {
  const asked = words(name).map(stem);
  const scored = exercises
    .map((exercise) => ({
      exercise,
      score: Math.max(...waysToSay(exercise).map((way) => likeness(way.map(stem), asked))),
    }))
    .filter(({ score }) => score >= 0.4)
    .sort((a, b) => b.score - a.score);
  const [best, second] = scored;
  const sure = best && best.score >= 0.8 && best.score - (second?.score ?? 0) >= 0.1;
  return sure
    ? { sure: best.exercise, closest: [] }
    : { sure: null, closest: scored.slice(0, 4).map(({ exercise }) => exercise) };
}

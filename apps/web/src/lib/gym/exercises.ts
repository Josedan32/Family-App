import type { components } from "@/lib/api/generated/schema";

type Schemas = components["schemas"];
export type CustomExercise = Schemas["CustomExerciseResponse"];
export type Muscle = CustomExercise["primary_muscle"];
export type Equipment = CustomExercise["equipment"];
export type Measure = CustomExercise["measure"];

export interface ExerciseList {
  catalog: Schemas["CatalogExerciseResponse"][];
  custom: CustomExercise[];
}

/** One to choose from, whether it is the catalog's or the member's own. */
export interface ExerciseOption {
  /** Unique in the list. */
  id: string;
  exerciseKey: string | null;
  customExerciseId: string | null;
  name: string;
  nameEn: string | null;
  aliases: string[];
  /** What it trains, the most trained first. */
  muscles: Muscle[];
  /** What only helps. */
  secondaryMuscles: Muscle[];
  equipment: Equipment;
  /** An own exercise has none. */
  category: string | null;
  measure: Measure;
  /** Names its picture files. */
  drawing: string | null;
  /** 2 when it shows the start and the finish. */
  poses: number;
}

/* docs/glossary.md §5C. */
export const MUSCLE_LABEL: Record<Muscle, string> = {
  abdominals: "Abdomen",
  abductors: "Abductores",
  adductors: "Aductores",
  biceps: "Bíceps",
  calves: "Pantorrillas",
  chest: "Pecho",
  forearms: "Antebrazos",
  glutes: "Glúteos",
  hamstrings: "Femorales",
  lats: "Dorsales",
  lower_back: "Espalda baja",
  middle_back: "Espalda media",
  neck: "Cuello",
  quadriceps: "Cuádriceps",
  shoulders: "Hombros",
  traps: "Trapecio",
  triceps: "Tríceps",
};

export const isMuscle = (text: string | null): text is Muscle =>
  text !== null && Object.hasOwn(MUSCLE_LABEL, text);

export const EQUIPMENT_LABEL: Record<Equipment, string> = {
  bands: "Banda",
  barbell: "Barra",
  body_only: "Sin equipo",
  cable: "Polea",
  dumbbell: "Mancuerna",
  exercise_ball: "Balón",
  ez_bar: "Barra Z",
  foam_roll: "Rodillo de espuma",
  kettlebells: "Kettlebell",
  machine: "Máquina",
  medicine_ball: "Balón medicinal",
  other: "Otro",
};

export const CATEGORY_LABEL: Record<string, string> = {
  strength: "Fuerza",
  stretching: "Estiramiento",
  plyometrics: "Pliometría",
  powerlifting: "Powerlifting",
  olympic_weightlifting: "Halterofilia",
  cardio: "Cardio",
  strongman: "Strongman",
};

/** What number to write down, so two people mean the same by 20. */
export const WEIGHT_HELP: Partial<Record<Equipment, string>> = {
  barbell: "El total, con la barra",
  ez_bar: "El total, con la barra",
  dumbbell: "El de una sola mancuerna",
  kettlebells: "El de una sola kettlebell",
  machine: "Lo que marca la máquina",
  cable: "Lo que marca la polea",
};

export function customOption(exercise: CustomExercise): ExerciseOption {
  return {
    id: exercise.id,
    exerciseKey: null,
    customExerciseId: exercise.id,
    name: exercise.name,
    nameEn: null,
    aliases: [],
    muscles: [exercise.primary_muscle],
    secondaryMuscles: exercise.secondary_muscles,
    equipment: exercise.equipment,
    category: null,
    measure: exercise.measure,
    drawing: null,
    poses: 0,
  };
}

const byName = (a: ExerciseOption, b: ExerciseOption) => a.name.localeCompare(b.name, "es");

/**
 * The member's own first: there are few, and they made them to use them. Then
 * those with a drawing, then the rest. Each group by name.
 */
export function toOptions({ catalog, custom }: ExerciseList): ExerciseOption[] {
  return [
    ...custom.map(customOption).sort(byName),
    ...catalog.map((exercise): ExerciseOption => ({
      id: exercise.key,
      exerciseKey: exercise.key,
      customExerciseId: null,
      name: exercise.name,
      nameEn: exercise.name_en,
      aliases: exercise.aliases,
      muscles: exercise.primary_muscles,
      secondaryMuscles: exercise.secondary_muscles,
      equipment: exercise.equipment,
      category: exercise.category,
      measure: exercise.measure,
      // An API from before the drawings does not send them.
      drawing: exercise.drawing ?? null,
      poses: exercise.poses ?? 0,
    })).sort((a, b) => Number(!a.drawing) - Number(!b.drawing) || byName(a, b)),
  ];
}

const FILLER = new Set(["a", "al", "con", "de", "del", "el", "en", "la", "las", "los", "the", "with", "y"]);

/** Without accents or capitals. */
export function plain(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

/** The words that say something. */
export function words(text: string): string[] {
  return (plain(text).match(/[a-z0-9]+/g) ?? []).filter((word) => !FILLER.has(word));
}

/** Each way of calling an exercise, as words. Kept, because every letter typed asks again. */
const spoken = new WeakMap<ExerciseOption, string[][]>();

export function waysToSay(exercise: ExerciseOption): string[][] {
  let ways = spoken.get(exercise);
  if (!ways) {
    ways = [exercise.name, ...exercise.aliases, ...(exercise.nameEn ? [exercise.nameEn] : [])].map(words);
    spoken.set(exercise, ways);
  }
  return ways;
}

/** How well one name answers the search: 0 when a word is missing, 1 when it says just that. */
function answers(name: string[], query: string[]): number {
  let score = 0;
  for (const word of query) {
    if (name.includes(word)) score += 1;
    else if (name.some((said) => said.startsWith(word))) score += 0.8;
    else return 0;
  }
  // What else the name says takes it away from what was asked.
  const share = score / Math.max(name.length, query.length);
  return name[0]?.startsWith(query[0]) ? share + 0.25 : share;
}

function relevance(exercise: ExerciseOption, query: string[]): number {
  const [name, ...others] = waysToSay(exercise);
  const best = Math.max(
    answers(name, query),
    // The name on screen counts a little more than the ones behind it.
    ...others.map((other) => answers(other, query) * 0.9),
  );
  // The words may be spread over the Spanish and the English name.
  const score = best || answers([name, ...others].flat(), query) / 10;
  // People look for what they lift: its stretches go after it.
  return exercise.category === "stretching" ? score * 0.7 : score;
}

/** The ones that answer the search, best first. */
export function searchExercises(exercises: ExerciseOption[], text: string): ExerciseOption[] {
  const query = words(text);
  if (!query.length) return exercises;
  return exercises
    .map((exercise) => ({ exercise, score: relevance(exercise, query) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ exercise }) => exercise);
}

export interface ExerciseFilters {
  muscle: string | null;
  equipment: string | null;
  category: string | null;
}

export const NO_EXERCISE_FILTERS: ExerciseFilters = { muscle: null, equipment: null, category: null };

/** By what it trains, not by what helps: nearly everything touches the shoulders a little. */
export function filterExercises(
  exercises: ExerciseOption[],
  { muscle, equipment, category }: ExerciseFilters,
): ExerciseOption[] {
  return exercises.filter(
    (exercise) =>
      (!muscle || (exercise.muscles as string[]).includes(muscle)) &&
      (!equipment || exercise.equipment === equipment) &&
      (!category || exercise.category === category),
  );
}

import type { components } from "@/lib/api/generated/schema";
import type { TimedValue } from "@/lib/chartGeometry";
import { addDays, formatDateRange } from "@/lib/dates";

import { MUSCLE_LABEL, type ExerciseOption, type Muscle } from "./exercises";
import { setText } from "./session";
import { formatWeight, type WeightUnit } from "./weight";

type Schemas = components["schemas"];
export type Best = Schemas["BestResponse"];
export type ExerciseCard = Schemas["ExerciseCardResponse"];
export type ExerciseProgress = Schemas["ExerciseProgressResponse"];
export type Progress = Schemas["ProgressResponse"];
export type MuscleSets = Schemas["MuscleSetsResponse"];

export const exerciseHref = (id: string) => `/personal/gym/ejercicios/${encodeURIComponent(id)}`;
export const muscleHref = (muscle: Muscle) => `/personal/gym/ejercicios?musculo=${muscle}`;

/** The card, as the rest of the gym knows an exercise. */
export function cardOption(card: ExerciseCard): ExerciseOption {
  return {
    id: card.exercise_key ?? card.custom_exercise_id ?? "",
    exerciseKey: card.exercise_key,
    customExerciseId: card.custom_exercise_id,
    name: card.name,
    nameEn: null,
    aliases: [],
    muscles: card.primary_muscles,
    secondaryMuscles: card.secondary_muscles,
    equipment: card.equipment,
    category: null,
    measure: card.measure,
    drawing: card.drawing,
    poses: card.poses,
  };
}

const RECORD_LABEL: Record<Best["kind"], string> = {
  weight: "Peso más alto",
  one_rep_max: "1RM estimado",
  reps: "Más reps",
  seconds: "Más tiempo",
};

export function bestLabel({ kind, weight_g }: Best): string {
  return kind === "reps" && weight_g ? "Más reps con el mismo peso" : RECORD_LABEL[kind];
}

/** "115 lb × 6", "138 lb", "14 reps", "75 seg". */
export function bestText(best: Best, unit: WeightUnit): string {
  if (best.kind === "one_rep_max") return formatWeight(best.estimated_1rm_g ?? 0, unit);
  if (!best.weight_g) return setText(best, unit);
  const weight = formatWeight(best.weight_g, unit);
  return best.kind === "seconds" ? `${best.seconds} seg con ${weight}` : `${weight} × ${best.reps}`;
}

export function setsLabel(sets: number): string {
  return sets === 1 ? "1 serie" : `${String(sets).replace(".", ",")} series`;
}

/** From how many sets each shade of the body starts. The same every week, so they compare. */
export const SET_LEVELS = [0, 0.5, 5, 10, 15] as const;

export function setsLevel(sets: number): number {
  return SET_LEVELS.findLastIndex((from) => sets >= from);
}

const MUSCLES = Object.keys(MUSCLE_LABEL) as Muscle[];

/** The ones trained, as they came, and then the others. */
export function everyMuscle(trained: MuscleSets[]): MuscleSets[] {
  const known = new Set(trained.map(({ muscle }) => muscle));
  return [
    ...trained,
    ...MUSCLES.filter((muscle) => !known.has(muscle)).map((muscle) => ({ muscle, sets: 0 })),
  ];
}

export const weekLabel = (monday: string) => formatDateRange(monday, addDays(monday, 6));

export type ChartView = "one_rep_max" | "best";

/** One point for each training that has the figure. */
export function chartOf({ measured_by, sessions }: ExerciseProgress, view: ChartView): TimedValue[] {
  const value = ({ best, estimated_1rm_g }: ExerciseProgress["sessions"][number]) => {
    if (view === "one_rep_max") return estimated_1rm_g;
    if (measured_by === "weight") return best.weight_g;
    return measured_by === "reps" ? best.reps : best.seconds;
  };
  return sessions.flatMap((one) => {
    const found = value(one);
    return found === null ? [] : [{ day: one.performed_on, value: found }];
  });
}

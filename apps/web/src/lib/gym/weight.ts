import type { components } from "@/lib/api/generated/schema";

export type WeightUnit = components["schemas"]["GymSettingsBody"]["weight_unit"];

export const WEIGHT_UNITS = [
  { value: "lb", label: "lb" },
  { value: "kg", label: "kg" },
] as const;

const GRAMS_PER: Record<WeightUnit, number> = { lb: 453.59237, kg: 1000 };

/** The most the API takes. */
const MAX_GRAMS = 2_000_000;

/** Up to two decimals: finer than any plate, and grams give them back exactly. */
const NUMBER = /^\d+(?:[.,]\d{1,2})?$/;

/** What was typed, in grams; null when it is not a weight. */
export function parseWeight(text: string, unit: WeightUnit): number | null {
  const typed = text.trim();
  if (!NUMBER.test(typed)) return null;
  const grams = Math.round(Number(typed.replace(",", ".")) * GRAMS_PER[unit]);
  return grams <= MAX_GRAMS ? grams : null;
}

/** In the unit, to two decimals. */
export function weightNumber(grams: number, unit: WeightUnit): number {
  return Math.round((grams / GRAMS_PER[unit]) * 100) / 100;
}

/** 7938 → "17,5" in lb, "7,94" in kg. Rounds what is shown, never what is kept. */
export function weightText(grams: number, unit: WeightUnit): string {
  return String(weightNumber(grams, unit)).replace(".", ",");
}

export function formatWeight(grams: number, unit: WeightUnit): string {
  return `${weightText(grams, unit)} ${unit}`;
}

/** What the buttons add and take away. */
export const WEIGHT_STEPS: Record<WeightUnit, [number, number]> = { lb: [2.5, 5], kg: [1.25, 2.5] };

/** From the number on screen, so 17,5 lb plus 2,5 is 20 and stays 20. */
export function stepWeight(grams: number | null, step: number, unit: WeightUnit): number {
  const next = Math.max(0, weightNumber(grams ?? 0, unit) + step);
  return Math.min(MAX_GRAMS, Math.round(next * GRAMS_PER[unit]));
}

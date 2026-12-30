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

/** 7938 → "17,5" in lb, "7,94" in kg. Rounds what is shown, never what is kept. */
export function weightText(grams: number, unit: WeightUnit): string {
  return String(Math.round((grams / GRAMS_PER[unit]) * 100) / 100).replace(".", ",");
}

export function formatWeight(grams: number, unit: WeightUnit): string {
  return `${weightText(grams, unit)} ${unit}`;
}

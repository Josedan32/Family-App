import { weightNumber, type WeightUnit } from "./weight";

/** In hundredths of the unit, so every sum is exact. */
const BAR: Record<WeightUnit, number> = { lb: 4500, kg: 2000 };
const PLATES: Record<WeightUnit, number[]> = {
  lb: [4500, 3500, 2500, 1000, 500, 250],
  kg: [2500, 2000, 1500, 1000, 500, 250, 125],
};

const say = (hundredths: number) => String(hundredths / 100).replace(".", ",");

export interface Loading {
  /** What goes on each side, heaviest first. */
  plates: number[];
  /** What no plate can make up, on each side. */
  missing: number;
  belowBar: boolean;
}

/** `grams` is the total, with the bar. */
export function platesPerSide(grams: number, unit: WeightUnit): Loading {
  const total = Math.round(weightNumber(grams, unit) * 100);
  if (total < BAR[unit]) return { plates: [], missing: 0, belowBar: true };
  let left = (total - BAR[unit]) / 2;
  const plates: number[] = [];
  for (const plate of PLATES[unit]) {
    while (left >= plate) {
      plates.push(plate);
      left -= plate;
    }
  }
  return { plates, missing: left, belowBar: false };
}

export function platesText({ plates, missing, belowBar }: Loading, unit: WeightUnit): string {
  if (belowBar) return `Menos que la barra (${say(BAR[unit])} ${unit})`;
  const load = plates.length ? plates.map(say).join(" + ") : "Solo la barra";
  return missing ? `${load}, y falta ${say(missing)} ${unit}` : load;
}

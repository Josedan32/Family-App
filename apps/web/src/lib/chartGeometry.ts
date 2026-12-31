/** Shapes for the hand-written charts. Positions only: amounts are never summed here. */

/** `max` is the height of the tallest bar. Anything above zero stays visible. */
export function barHeights(values: number[], max: number): number[] {
  const tallest = Math.max(...values, 0);
  return values.map((value) =>
    value <= 0 || tallest === 0 ? 0 : Math.max((value / tallest) * max, 2),
  );
}

export interface TimedValue {
  /** ISO. */
  day: string;
  value: number;
}

/**
 * Each point at its place in time, `x` from 0 to 100. The scale goes from the
 * lowest to the highest, not from zero: what matters is how it changes.
 */
export function timeline(points: TimedValue[], height: number): { x: number; y: number }[] {
  const days = points.map(({ day }) => Date.parse(day));
  const values = points.map(({ value }) => value);
  const [first, last] = [Math.min(...days), Math.max(...days)];
  const [low, high] = [Math.min(...values), Math.max(...values)];
  return points.map((_, i) => ({
    x: last === first ? 50 : ((days[i] - first) / (last - first)) * 100,
    y: high === low ? height / 2 : height - ((values[i] - low) / (high - low)) * height,
  }));
}

/** One point per column, centred in it. The scale always includes zero. */
export function linePoints(
  values: number[],
  width: number,
  height: number,
): { x: number; y: number }[] {
  const top = Math.max(...values, 0);
  const bottom = Math.min(...values, 0);
  const range = top - bottom || 1;
  const column = width / values.length;
  return values.map((value, i) => ({
    x: column * (i + 0.5),
    y: height - ((value - bottom) / range) * height,
  }));
}

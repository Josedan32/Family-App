/** Shapes for the hand-written charts. Positions only: amounts are never summed here. */

/** One arc per share, on a circle whose length is 10_000. */
export function donutArcs(sharesBp: number[]): { offset: number; length: number }[] {
  let offset = 0;
  return sharesBp.map((length) => {
    const arc = { offset, length };
    offset += length;
    return arc;
  });
}

/** `max` is the height of the tallest bar. Anything above zero stays visible. */
export function barHeights(values: number[], max: number): number[] {
  const tallest = Math.max(...values, 0);
  return values.map((value) =>
    value <= 0 || tallest === 0 ? 0 : Math.max((value / tallest) * max, 2),
  );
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

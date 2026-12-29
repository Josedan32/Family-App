import { describe, expect, it } from "vitest";

import { barHeights, donutArcs, linePoints } from "../chartGeometry";

describe("donutArcs", () => {
  it("lays the shares end to end", () => {
    expect(donutArcs([5000, 3000, 2000])).toEqual([
      { offset: 0, length: 5000 },
      { offset: 5000, length: 3000 },
      { offset: 8000, length: 2000 },
    ]);
  });
});

describe("barHeights", () => {
  it("scales to the tallest", () => {
    expect(barHeights([50, 100, 0], 80)).toEqual([40, 80, 0]);
  });
  it("is flat, never NaN, with nothing to show", () => {
    expect(barHeights([0, 0], 100)).toEqual([0, 0]);
  });
  it("keeps a small amount visible next to a huge one", () => {
    expect(barHeights([1, 1_000_000], 100)[0]).toBe(2);
  });
});

describe("linePoints", () => {
  it("centres each point in its column, measured from zero", () => {
    expect(linePoints([0, 100], 200, 50)).toEqual([
      { x: 50, y: 50 },
      { x: 150, y: 0 },
    ]);
  });
  it.each([[[0, 0, 0]], [[70, 70, 70]], [[-50, 20, 100]], [[-5, -5, -5]]])(
    "stays inside the plot for %j",
    (values) => {
      for (const { y } of linePoints(values, 300, 100)) {
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(100);
      }
    },
  );
});

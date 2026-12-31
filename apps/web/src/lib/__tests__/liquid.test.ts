import { describe, expect, it } from "vitest";

import { liquidFrames, stainFrames } from "../liquid";

const points = (frame: string) =>
  frame
    .slice("polygon(".length, -1)
    .split(", ")
    .map((pair) => pair.split(" ").map((v) => Number.parseFloat(v)) as [number, number]);

const radii = (frame: string) => points(frame).map(([x, y]) => Math.hypot(x - 100, y - 200));

describe("liquidFrames", () => {
  const frames = liquidFrames(100, 200, 500);

  it("keeps the same number of points, so the browser can interpolate", () => {
    expect(new Set(frames.map((frame) => points(frame).length)).size).toBe(1);
  });

  it("starts as nothing at the origin", () => {
    expect(Math.max(...radii(frames[0]))).toBe(0);
  });

  it("wobbles on the way", () => {
    const middle = radii(frames[Math.floor(frames.length / 3)]);
    expect(Math.max(...middle) - Math.min(...middle)).toBeGreaterThan(20);
  });

  it("ends as a circle that covers the reach", () => {
    const last = radii(frames.at(-1)!);
    expect(Math.min(...last)).toBeGreaterThanOrEqual(500);
    expect(Math.max(...last) - Math.min(...last)).toBeLessThan(1);
  });
});

describe("stainFrames", () => {
  // Pressed near the bottom left of a 400 by 800 screen.
  const frames = stainFrames(100, 600, 400, 800);
  const from = (frame: string) => points(frame).map(([x, y]) => Math.hypot(x - 100, y - 600));
  const at = (share: number) => from(frames[Math.round((frames.length - 1) * share)]);
  const farthest = Math.hypot(300, 600);

  it("starts as nothing where it was pressed", () => {
    expect(Math.max(...at(0))).toBe(0);
  });

  it("rushes out to the sides and then settles, unevenly", () => {
    expect(Math.max(...at(0.25))).toBeGreaterThan(farthest * 0.45);
    expect(Math.max(...at(0.25))).toBeLessThan(farthest * 0.85);
    expect(Math.max(...at(0.5))).toBeGreaterThan(Math.min(...at(0.5)) * 1.3);
  });

  it("never pulls back anywhere", () => {
    let before = from(frames[0]);
    for (const frame of frames.slice(1)) {
      const now = from(frame);
      // A tenth of a pixel of rounding.
      expect(Math.min(...now.map((r, i) => r - before[i]))).toBeGreaterThan(-0.2);
      before = now;
    }
  });

  it("ends covering the whole screen, with the same points all along", () => {
    expect(Math.min(...at(1))).toBeGreaterThanOrEqual(farthest);
    expect(new Set(frames.map((frame) => points(frame).length)).size).toBe(1);
  });
});

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { MODULES } from "../modules";
import { TOUR } from "../tour/content";

const root = join(process.cwd(), "src");
const source = readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".tsx") && !file.includes("__tests__"))
  .map((file) => readFileSync(join(root, file), "utf8"))
  .join("\n");
const anchors = new Set([...source.matchAll(/"([a-z]+\.[a-z]+)"/g)].map(([, name]) => name));

describe("what the tour says", () => {
  it.each(MODULES.map(({ id }) => id))("explains %s in one short sentence", (id) => {
    const { pitch } = TOUR[id];
    expect(pitch).toMatch(/^[^.]+\.$/);
    expect(pitch.length).toBeLessThanOrEqual(90);
  });

  it.each(MODULES.map(({ id }) => id))("walks %s in three steps at most", (id) => {
    const { steps } = TOUR[id];
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.length).toBeLessThanOrEqual(3);
    for (const { text } of steps) expect(text.length, text).toBeLessThanOrEqual(140);
  });

  // A page that is moved around keeps its anchors, or this says which one is gone.
  it("points only at anchors some screen has", () => {
    const wanted = MODULES.flatMap(({ id }) => TOUR[id].steps.map(({ anchor }) => anchor));
    expect(wanted.filter((anchor) => !anchors.has(anchor))).toEqual([]);
  });
});

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..", "..");

// docs/design-system.md §5. 12, 14, 16 and 18 have a class of their own; 22, 28
// and 40 do not, so they are written out, and nothing else is.
const WRITTEN_OUT = new Set(["1.375rem", "1.75rem", "2.5rem"]);

/** The cards screens have their own review; the coming-soon page is Gym and Viajes. */
const LATER = [/creditCards/, /tarjetas/, /ComingSoon/];

function components(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : components(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

describe("the type scale", () => {
  it("has no size outside 12, 14, 16, 18, 22, 28 and 40 px", () => {
    const strays = components(SRC)
      .map((path) => relative(SRC, path).split(sep).join("/"))
      .filter((path) => !LATER.some((area) => area.test(path)))
      .flatMap((path) => {
        const source = readFileSync(join(SRC, path), "utf8");
        const named = source.match(/\btext-(?:[2-9]?xl)\b/g) ?? [];
        const written = [...source.matchAll(/\btext-\[(?:min\()?([\d.]+(?:rem|px))/g)]
          .filter(([, size]) => !WRITTEN_OUT.has(size))
          .map(([match]) => match);
        return [...named, ...written].map((size) => `${path}: ${size}`);
      });
    expect(strays).toEqual([]);
  });
});

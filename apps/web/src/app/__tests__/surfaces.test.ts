import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const root = join(process.cwd(), "src");
const css = readFileSync(join(root, "app/globals.css"), "utf8");
const sources = readdirSync(root, { recursive: true, encoding: "utf8" })
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => file.endsWith(".tsx") && !file.includes("__tests__"))
  // The cards screens have their own review.
  .filter((file) => !/creditCards|tarjetas/.test(file))
  .map((file) => [file, readFileSync(join(root, file), "utf8")] as const);

const filesWith = (pattern: RegExp) =>
  sources.filter(([, source]) => pattern.test(source)).map(([file]) => file);

describe("surfaces", () => {
  it("has one card for both spaces", () => {
    expect(css).toMatch(/@layer components \{\s*\.hub-card \{[^}]*border-radius: 20px/);
    expect(filesWith(/rounded-2xl border (border-border|border-brand) bg-surface(?!-)/)).toEqual([
      // A control, not a card.
      "components/ui/MonthStepper.tsx",
    ]);
  });

  it("fills a chosen option with the brand, never with its contrast", () => {
    expect(filesWith(/bg-brand-contrast/)).toEqual([]);
  });
});

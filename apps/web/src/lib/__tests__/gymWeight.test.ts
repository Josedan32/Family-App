import { describe, expect, it } from "vitest";

import { formatWeight, parseWeight, weightText } from "../gym/weight";

describe("gym weights", () => {
  it("keeps 17,5 lb through grams, and shows it as 7,94 kg", () => {
    const grams = parseWeight("17,5", "lb");
    expect(grams).toBe(7938);
    expect(weightText(7938, "lb")).toBe("17,5");
    expect(weightText(7938, "kg")).toBe("7,94");
    expect(formatWeight(7938, "kg")).toBe("7,94 kg");
  });

  it("gives back every plate and dumbbell as it was typed", () => {
    for (let quarters = 0; quarters <= 2000; quarters += 1) {
      const typed = String(quarters / 4).replace(".", ",");
      for (const unit of ["lb", "kg"] as const) {
        expect(weightText(parseWeight(typed, unit)!, unit)).toBe(typed);
      }
    }
  });

  it("takes a point as well as a comma, and spaces around it", () => {
    expect(parseWeight(" 17.5 ", "lb")).toBe(7938);
    expect(parseWeight("20", "kg")).toBe(20000);
    expect(parseWeight("0", "kg")).toBe(0);
  });

  it.each(["", "abc", "-5", "1,2,3", "1.000,5", "45 x 2", "5000"])("does not guess %j", (text) => {
    expect(parseWeight(text, "lb")).toBeNull();
  });
});

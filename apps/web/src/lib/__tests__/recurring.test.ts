import { describe, expect, it } from "vitest";

import { nextRecurringDate } from "../recurring";

describe("nextRecurringDate", () => {
  // The same cases the API is tested with: the form announces what it will do.
  it.each([
    ["monthly", "2026-12-31", "2026-12-31", "2027-01-31"],
    ["monthly", "2027-01-31", "2027-01-31", "2027-02-28"],
    ["monthly", "2027-01-31", "2027-03-01", "2027-03-31"],
    ["monthly", "2028-01-30", "2028-02-01", "2028-02-29"],
    ["monthly", "2026-08-20", "2026-12-20", "2026-12-20"],
    ["monthly", "2027-02-10", "2026-12-20", "2027-03-10"],
    ["biweekly", "2027-01-15", "2027-01-15", "2027-01-30"],
    ["biweekly", "2027-01-15", "2027-02-16", "2027-02-28"],
    ["biweekly", "2026-12-16", "2026-12-16", "2027-01-01"],
    ["biweekly", "2027-01-31", "2027-01-31", "2027-02-15"],
    ["biweekly", "2027-01-31", "2027-03-16", "2027-03-31"],
    ["biweekly", "2026-12-05", "2026-12-20", "2026-12-20"],
  ] as const)("%s from %s, seen on %s, is %s", (frequency, first, today, next) => {
    expect(nextRecurringDate(frequency, first, today)).toBe(next);
  });
});

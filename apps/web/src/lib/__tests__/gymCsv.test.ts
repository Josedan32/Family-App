import { describe, expect, it } from "vitest";

import { parseCsv } from "../gym/csv";

describe("reading a csv", () => {
  it("keeps commas, quotes and line breaks inside quotes", () => {
    expect(parseCsv('\uFEFFa,b\r\n"1,5","dice ""ya""\nmañana"\r\n')).toEqual([
      ["a", "b"], ["1,5", 'dice "ya"\nmañana'],
    ]);
  });

  it("reads one that a Spanish spreadsheet saved with semicolons", () => {
    expect(parseCsv("Día;Ejercicio\nLunes;Remo, con barra")).toEqual([
      ["Día", "Ejercicio"], ["Lunes", "Remo, con barra"],
    ]);
  });

  it("leaves blank lines out, and keeps empty cells", () => {
    expect(parseCsv("a,b\n\n,\n1,\n")).toEqual([["a", "b"], ["1", ""]]);
  });
});

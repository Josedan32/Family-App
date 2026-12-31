import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

interface Country {
  code: string;
  name: string;
  continent: string;
  center: [number, number];
  path: string | null;
}
type City = [country: string, name: string, region: string, lon: number, lat: number];

const read = (path: string) => JSON.parse(readFileSync(join(process.cwd(), path), "utf8"));
const map = read("public/travel/map.v1.json") as { width: number; height: number; countries: Country[] };
const cities = read("public/travel/cities.v1.json") as City[];
const codes = read("../api/src/family_api/data/countries.json") as string[];
const byCode = new Map(map.countries.map((country) => [country.code, country]));

/** The horizontal reach of a path of absolute M and L commands. */
const reach = (path: string) => {
  const xs = [...path.matchAll(/[ML](-?[\d.]+),/g)].map(([, x]) => Number(x));
  return [Math.min(...xs), Math.max(...xs)];
};

describe("the generated travel map", () => {
  it("has one entry per two-letter code, the same ones the API accepts", () => {
    expect(map.countries.every(({ code }) => /^[A-Z]{2}$/.test(code))).toBe(true);
    expect(byCode.size).toBe(map.countries.length);
    expect([...byCode.keys()].sort()).toEqual(codes);
    expect(byCode.has("AQ")).toBe(false);
  });

  it("names every country once, in Spanish", () => {
    expect(new Set(map.countries.map(({ name }) => name)).size).toBe(map.countries.length);
    const names = { XK: "Kosovo", TW: "Taiwán", SZ: "Esuatini", SX: "Sint Maarten", MF: "San Martín" };
    for (const [code, name] of Object.entries(names)) expect(byCode.get(code)?.name).toBe(name);
  });

  it("puts each one in one of the five continents", () => {
    expect(new Set(map.countries.map(({ continent }) => continent))).toEqual(
      new Set(["América", "Europa", "África", "Asia", "Oceanía"]),
    );
  });

  it("draws the French overseas regions apart from France", () => {
    for (const code of ["GF", "GP", "MQ", "RE", "YT"]) expect(byCode.has(code), code).toBe(true);
    const [left, right] = reach(byCode.get("FR")!.path!);
    expect(right - left).toBeLessThan(50);
    expect(byCode.get("GF")!.center[0]).toBeLessThan(left);
  });

  it("keeps the smallest ones as a point inside the map", () => {
    for (const code of ["SG", "MT", "VA"]) {
      const { path, center: [x, y] } = byCode.get(code)!;
      expect(path, code).toBeNull();
      expect(x > 0 && x < map.width && y > 0 && y < map.height, code).toBe(true);
    }
  });

  it("lists the cities by population, each in a known country", () => {
    expect(cities.filter(([country]) => !byCode.has(country))).toEqual([]);
    expect(cities[0][1]).toBe("Tokio");
    expect(cities).toContainEqual(["CO", "Medellín", "Antioquia", expect.any(Number), expect.any(Number)]);
    expect(cities.find(([, name]) => name === "Cayena")?.[0]).toBe("GF");
    expect(cities.find(([, name]) => name === "Hargeisa")?.[0]).toBe("SO");
  });
});

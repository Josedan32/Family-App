import { describe, expect, it } from "vitest";

import { CITIES, MAP, place } from "@/test/travelServer";

import { countryStatuses, figures, groupByCountry, journeySteps, stepMs } from "../travel/places";
import { project } from "../travel/map";
import { searchPlaces } from "../travel/search";

const medellin = { city: "Medellín", latitude: 6.27, longitude: -75.57 };

describe("the state of a country", () => {
  it("is visited with any place visited or lived in, whatever else is wished", () => {
    const statuses = countryStatuses([
      place("a", "wish", "PE"), place("b", "visited", "PE", { city: "Lima" }),
      place("c", "home", "CO"), place("d", "wish", "CO"), place("e", "wish", "JP"),
    ]);
    expect([...statuses]).toEqual([["PE", "visited"], ["CO", "visited"], ["JP", "wish"]]);
  });
});

describe("the figures", () => {
  it("count each country, city and continent once", () => {
    const places = [
      place("a", "home", "CO", medellin), place("b", "visited", "CO", { city: "medellin" }),
      place("c", "visited", "ES"), place("d", "visited", "ES", { city: "Madrid" }),
      place("e", "wish", "JP"), place("f", "wish", "JP", { city: "Kioto" }),
    ];
    expect(figures(places, MAP)).toEqual({ countries: 2, cities: 2, continents: 2, wishes: 2 });
  });
});

describe("the list", () => {
  it("holds every place once, by country in Spanish order", () => {
    const places = [
      place("a", "visited", "ES", { year: 2020 }), place("b", "home", "CO"),
      place("c", "wish", "ES", { city: "Sevilla" }), place("d", "visited", "ES", { city: "Ávila" }),
    ];
    const groups = groupByCountry(places, MAP, "visited");
    expect(groups.map((g) => [g.name, g.places.map((p) => p.id)])).toEqual([
      ["Colombia", ["b"]], ["España", ["a", "d"]],
    ]);
    expect(groupByCountry(places, MAP, "wish").map((g) => g.places.map((p) => p.id))).toEqual([["c"]]);
  });
});

describe("the journey", () => {
  it("goes by year, and leaves those without one for the end", () => {
    const steps = journeySteps([
      place("a", "visited", "ES"), place("b", "visited", "PE", { year: 2022 }),
      place("c", "home", "CO"), place("d", "visited", "MX", { year: 2015 }), place("e", "wish", "JP"),
    ]);
    expect(steps.map((p) => p.id)).toEqual(["d", "b", "a"]);
  });

  it("never lasts more than fifteen seconds", () => {
    for (const n of [1, 5, 12, 100, 1000]) expect(n * stepMs(n), String(n)).toBeLessThanOrEqual(12_500);
    expect(stepMs(3)).toBeGreaterThan(1000);
  });
});

describe("a place on the map", () => {
  it("falls where the map was drawn", () => {
    // Points of the map, whose centers were worked out by the generator.
    for (const [code, lon, lat] of [["VA", 12.45, 41.9], ["SG", 103.82, 1.35], ["NU", -169.87, -19.05]] as const) {
      const [x, y] = project(MAP, lon, lat);
      const [cx, cy] = MAP.countries.find((c: { code: string }) => c.code === code).center;
      expect(Math.hypot(x - cx, y - cy), code).toBeLessThan(1);
    }
  });
});

describe("the search", () => {
  const first = (query: string, country?: string) => {
    const [found] = searchPlaces(query, MAP, CITIES, country);
    return found && [found.countryCode, found.city];
  };

  it.each([["medellin", ["CO", "Medellín"]], ["PERU", ["PE", null]], ["japon", ["JP", null]],
    ["ciudad del vaticano", ["VA", null]], ["singapur", ["SG", null]], ["malta", ["MT", null]]])(
    "finds %s without accents or capitals", (query, expected) => expect(first(query)).toEqual(expected),
  );

  it("puts first what starts like it, and the bigger city before the smaller", () => {
    const found = searchPlaces("lim", MAP, CITIES);
    expect(found[0].city).toBe("Lima");
    expect(found.length).toBeLessThanOrEqual(30);
  });

  it("stays in one country when asked, and finds nothing for nothing", () => {
    expect(first("santiago", "ES")).toEqual(["ES", "Santiago de Compostela"]);
    expect(searchPlaces("  ", MAP, CITIES)).toEqual([]);
    expect(searchPlaces("xyzzy", MAP, CITIES)).toEqual([]);
  });
});

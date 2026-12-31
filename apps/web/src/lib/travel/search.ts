import type { City, TravelMap } from "./map";

export interface FoundPlace {
  countryCode: string;
  countryName: string;
  /** Null: the whole country. */
  city: string | null;
  region: string;
  latitude: number | null;
  longitude: number | null;
}

const MOST = 30;

export const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

/** Without accents, once per file: there are thousands of cities and every key searches. */
const plainNames = new WeakMap<City[], string[]>();
function namesOf(cities: City[]): string[] {
  const known = plainNames.get(cities) ?? cities.map(([, name]) => plain(name));
  plainNames.set(cities, known);
  return known;
}

/** 0 is the same name, and the higher the further; null does not match. */
function distance(name: string, query: string): number | null {
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  if (name.includes(` ${query}`)) return 2;
  return name.includes(query) ? 3 : null;
}

/** Countries before cities, and big cities before small ones. */
export function searchPlaces(
  text: string, map: TravelMap, cities: City[], onlyCountry?: string,
): FoundPlace[] {
  const query = plain(text);
  if (!query) return [];
  const byDistance: FoundPlace[][] = [[], [], [], []];
  if (!onlyCountry) {
    for (const { code, name } of map.countries) {
      const far = distance(plain(name), query);
      if (far === null) continue;
      byDistance[far].push({
        countryCode: code, countryName: name, city: null, region: "", latitude: null, longitude: null,
      });
    }
  }
  const countryNames = new Map(map.countries.map(({ code, name }) => [code, name]));
  const names = namesOf(cities);
  cities.forEach(([code, city, region, longitude, latitude], index) => {
    if (onlyCountry && code !== onlyCountry) return;
    const far = distance(names[index], query);
    if (far === null) return;
    byDistance[far].push({
      countryCode: code, countryName: countryNames.get(code) ?? code, city, region, latitude, longitude,
    });
  });
  return byDistance.flat().slice(0, MOST);
}

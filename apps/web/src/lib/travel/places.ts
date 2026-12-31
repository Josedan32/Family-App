import type { components } from "@/lib/api/generated/schema";

import type { TravelMap } from "./map";
import { plain } from "./search";

export type Place = components["schemas"]["PlaceResponse"];
export type PlaceStatus = Place["status"];
export type NewPlace = Omit<Place, "id">;
/** What the map paints. Having been there wins over wanting to go. */
export type CountryStatus = "visited" | "wish";

export const STATUS_LABELS: Record<PlaceStatus, string> = {
  visited: "Estuve", wish: "Quiero ir", home: "Vivo aquí",
};

const isWish = (place: Place) => place.status === "wish";
export const statusSide = (place: Place): CountryStatus => (isWish(place) ? "wish" : "visited");

export function countryStatuses(places: Place[]): Map<string, CountryStatus> {
  const statuses = new Map<string, CountryStatus>();
  for (const place of places) {
    if (statuses.get(place.country_code) !== "visited") {
      statuses.set(place.country_code, statusSide(place));
    }
  }
  return statuses;
}

export const isSamePlace = (
  a: Pick<Place, "country_code" | "city">, b: Pick<Place, "country_code" | "city">,
) => a.country_code === b.country_code && plain(a.city ?? "") === plain(b.city ?? "");

export function figures(places: Place[], map: TravelMap) {
  const been = places.filter((place) => !isWish(place));
  const countries = new Set(been.map((place) => place.country_code));
  return {
    countries: countries.size,
    cities: new Set(
      been.flatMap(({ country_code, city }) => (city ? `${country_code} ${plain(city)}` : [])),
    ).size,
    continents: new Set(
      map.countries.filter(({ code }) => countries.has(code)).map(({ continent }) => continent),
    ).size,
    wishes: places.length - been.length,
  };
}

export interface CountryGroup {
  code: string;
  name: string;
  /** The whole country first, then its cities by name. */
  places: Place[];
}

export function groupByCountry(
  places: Place[], map: TravelMap, side: CountryStatus,
): CountryGroup[] {
  const names = new Map(map.countries.map(({ code, name }) => [code, name]));
  const groups = new Map<string, Place[]>();
  for (const place of places) {
    if (statusSide(place) !== side) continue;
    groups.set(place.country_code, [...(groups.get(place.country_code) ?? []), place]);
  }
  return [...groups]
    .map(([code, own]) => ({
      code,
      name: names.get(code) ?? code,
      places: own.sort((a, b) => (a.city ?? "").localeCompare(b.city ?? "", "es")),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/** Every visit in order of year; without one there is no telling when, so last. */
export function journeySteps(places: Place[]): Place[] {
  return places
    .filter((place) => place.status === "visited")
    .sort((a, b) => (a.year ?? Infinity) - (b.year ?? Infinity));
}

const LONGEST_STEP_MS = 1400;
const LONGEST_JOURNEY_MS = 12_500;
/** How long the wishes stay at the end, before the journey is over. */
export const WISHES_MS = 1500;

export const stepMs = (steps: number) => Math.min(LONGEST_STEP_MS, LONGEST_JOURNEY_MS / steps);

const FIRST_YEAR = 1900;

/** Why a year cannot be saved, or null. Empty is fine: it is optional. */
export function yearError(text: string, currentYear: number): string | null {
  const year = Number(text);
  return text === "" || (/^\d{4}$/.test(text) && year >= FIRST_YEAR && year <= currentYear)
    ? null
    : `Entre ${FIRST_YEAR} y ${currentYear}`;
}

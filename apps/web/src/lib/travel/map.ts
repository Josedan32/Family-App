export type Continent = "América" | "Europa" | "África" | "Asia" | "Oceanía";
export type Point = [x: number, y: number];

export interface Country {
  code: string;
  name: string;
  continent: Continent;
  center: Point;
  /** Null for the ones too small to draw: they are a point at their center. */
  path: string | null;
}

/** `public/travel/map.v1.json`, written by scripts/build-travel-map.mjs. */
export interface TravelMap {
  width: number;
  height: number;
  projection: { rotation: number; scale: number; x: number; y: number };
  countries: Country[];
}

/** `public/travel/cities.v1.json`, from the most populated to the least. */
export type City = [country: string, name: string, region: string, lon: number, lat: number];

const RADIANS = Math.PI / 180;

/** Where a place falls on the map: Equal Earth, the projection it was drawn in. */
export function project({ projection }: TravelMap, lon: number, lat: number): Point {
  const turned = ((((lon + projection.rotation + 180) % 360) + 360) % 360) - 180;
  const t = Math.asin((Math.sqrt(3) / 2) * Math.sin(lat * RADIANS));
  const t2 = t * t;
  const t6 = t2 * t2 * t2;
  const x = (turned * RADIANS * Math.cos(t))
    / ((Math.sqrt(3) / 2) * (1.340264 + 3 * -0.081106 * t2 + t6 * (7 * 0.000893 + 9 * 0.003796 * t2)));
  const y = t * (1.340264 + -0.081106 * t2 + t6 * (0.000893 + 0.003796 * t2));
  return [projection.x + projection.scale * x, projection.y - projection.scale * y];
}

/** What each button shows, in units of the map: left, top, right, bottom. */
export const REGIONS: Record<Continent, [number, number, number, number]> = {
  América: [70, 40, 380, 454],
  Europa: [410, 10, 620, 130],
  África: [400, 100, 630, 390],
  Asia: [540, 20, 865, 265],
  Oceanía: [740, 180, 1000, 430],
};
export const CONTINENTS = Object.keys(REGIONS) as Continent[];

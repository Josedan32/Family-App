/**
 * Writes the travel map: `public/travel/` for the web, and the country codes
 * for the API.
 *
 *     node scripts/build-travel-map.mjs [folder with the two source files]
 *
 * Source: Natural Earth v5.1.2, public domain. Only the output is committed. To
 * publish other data, change the version in the names: browsers may keep these.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { geoArea, geoEqualEarth, geoPath } from "d3-geo";
import { geoProject } from "d3-geo-projection";
import { merge } from "topojson-client";
import { topology } from "topojson-server";
import { filter, filterWeight, presimplify, simplify } from "topojson-simplify";

const SOURCE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson";
const FILES = {
  ne_50m_admin_0_countries: "3e458fc036ad0a66411f2c1e6cac49c5d7bfb81cb1123bc513b22511a2b7fdeb",
  ne_10m_populated_places: "9b8e3de09048ef00dfc70357dbb9fa324493f214b5e0ae4daf1aa79a8d10116b",
};

const WIDTH = 1000;
/** Eastwards, so that the cut falls in the Bering Strait. */
const ROTATION = -11;
/** Square units of the map, 36 km to a side. */
const SIMPLIFY = 0.1;
/** Smaller than this, a finger or an eye needs a point instead. */
const POINT = 1;

const CONTINENTS = {
  "North America": "América", "South America": "América",
  Europe: "Europa", Africa: "África", Asia: "Asia", Oceania: "Oceanía",
};
/** The source leaves these in the open ocean. */
const ISLANDS = {
  GS: "América", IO: "Asia", MV: "Asia", SH: "África", SC: "África", MU: "África", TF: "África",
  HM: "Oceanía",
};
const NAMES = {
  XK: "Kosovo", TW: "Taiwán", SZ: "Esuatini", SX: "Sint Maarten", MF: "San Martín",
};
/** Drawn with another country, by the source's own code. */
const CODES = { SOL: "SO", CYN: "CY", KOS: "XK" };
/** Antarctica, and a disputed glacier without a code. */
const LEFT_OUT = new Set(["ATA", "KAS"]);
/** Regions the source draws as part of France: a corner to corner box. */
const OVERSEAS = [
  { code: "GF", name: "Guayana Francesa", continent: "América", box: [-55, 2, -51, 6] },
  { code: "GP", name: "Guadalupe", continent: "América", box: [-62, 15.8, -60.9, 16.6] },
  { code: "MQ", name: "Martinica", continent: "América", box: [-61.3, 14.3, -60.7, 15] },
  { code: "RE", name: "Reunión", continent: "África", box: [55, -21.5, 56, -20.7] },
  { code: "YT", name: "Mayotte", continent: "África", box: [44.9, -13.1, 45.4, -12.5] },
];

async function load(name) {
  const folder = process.argv[2];
  const bytes = folder
    ? await readFile(join(folder, `${name}.geojson`))
    : Buffer.from(await (await fetch(`${SOURCE}/${name}.geojson`)).arrayBuffer());
  const hash = createHash("sha256").update(bytes).digest("hex");
  if (hash !== FILES[name]) throw new Error(`${name} is not the one of v5.1.2: ${hash}`);
  return JSON.parse(bytes.toString("utf8")).features;
}

const codeOf = ({ ADM0_A3, ISO_A2_EH, ISO_A2 }) => CODES[ADM0_A3] ?? ISO_A2_EH ?? ISO_A2;

const polygons = ({ type, coordinates }) => (type === "Polygon" ? [coordinates] : coordinates);

function overseasOf([ring]) {
  const [lon, lat] = ring[0];
  return OVERSEAS.find(({ box: [w, s, e, n] }) => lon >= w && lon <= e && lat >= s && lat <= n);
}

/** One feature per code and source shape; those of a code are joined later. */
function split(features) {
  return features
    .filter(({ properties }) => !LEFT_OUT.has(properties.ADM0_A3))
    .flatMap(({ properties, geometry }) => {
      const code = codeOf(properties);
      const parts = new Map();
      for (const polygon of polygons(geometry)) {
        const key = (code === "FR" && overseasOf(polygon)?.code) || code;
        parts.set(key, [...(parts.get(key) ?? []), polygon]);
      }
      return [...parts].map(([part, coordinates]) => ({
        type: "Feature",
        properties: {
          code: part,
          // The one that gives its name when several share a code.
          main: !(properties.ADM0_A3 in CODES && part !== "XK") && properties.TYPE !== "Dependency"
            && !["IOA", "ATC"].includes(properties.ADM0_A3),
          name: OVERSEAS.find((o) => o.code === part)?.name ?? NAMES[part] ?? properties.NAME_ES,
          continent: OVERSEAS.find((o) => o.code === part)?.continent
            ?? ISLANDS[part] ?? CONTINENTS[properties.CONTINENT],
        },
        geometry: { type: "MultiPolygon", coordinates },
      }));
    });
}

const round = (value) => Math.round(value * 10) / 10;
const flat = geoPath().digits(1);

/** Of its biggest part: between Alaska and Florida there is only Canada. */
function centerOf({ coordinates }) {
  const biggest = coordinates
    .map((polygon) => ({ type: "Polygon", coordinates: polygon }))
    .reduce((a, b) => (flat.area(b) > flat.area(a) ? b : a));
  return flat.centroid(biggest).map(round);
}

const land = split(await load("ne_50m_admin_0_countries"));
if (land.some((feature) => geoArea(feature) > 2 * Math.PI)) throw new Error("A shape is inside out");

const projection = geoEqualEarth()
  .rotate([ROTATION, 0])
  .fitWidth(WIDTH, { type: "FeatureCollection", features: land });
const height = Math.ceil(geoPath(projection).bounds({ type: "FeatureCollection", features: land })[1][1]);

const projected = geoProject({ type: "FeatureCollection", features: land }, projection);
const whole = topology({ countries: projected });
const weighted = presimplify(whole);
const light = simplify(filter(weighted, filterWeight(weighted, SIMPLIFY)), SIMPLIFY);

const byCode = (topo) => Map.groupBy(topo.objects.countries.geometries, (g) => g.properties.code);
const full = byCode(whole);
const drawn = byCode(light);

const countries = [...full].map(([code, geometries]) => {
  const { name, continent } = (geometries.find((g) => g.properties.main) ?? geometries[0]).properties;
  const shape = merge(whole, geometries);
  const big = flat.area(shape) >= POINT;
  const kept = (drawn.get(code) ?? []).filter((g) => g.type);
  const path = big && kept.length ? flat(merge(light, kept)) : null;
  return { code, name, continent, center: centerOf(shape), path: path || null };
}).sort((a, b) => a.name.localeCompare(b.name, "es"));

const known = new Set(countries.map(({ code }) => code));
const cities = (await load("ne_10m_populated_places"))
  .map(({ properties: p, geometry }) => ({
    population: p.POP_MAX,
    row: [
      CODES[p.ADM0_A3] ?? p.ISO_A2, p.NAME_ES || p.NAME, p.ADM1NAME ?? "",
      ...geometry.coordinates.map((degrees) => Math.round(degrees * 1e4) / 1e4),
    ],
  }))
  .filter(({ row }) => known.has(row[0]))
  .sort((a, b) => b.population - a.population)
  .map(({ row }) => row);

const root = fileURLToPath(new URL("..", import.meta.url));
const travel = join(root, "public", "travel");
await mkdir(travel, { recursive: true });
/** What the web needs to place a city without a map library. */
const [x, y] = projection.translate();
const map = {
  width: WIDTH, height, projection: { rotation: ROTATION, scale: projection.scale(), x, y }, countries,
};
await writeFile(join(travel, "map.v1.json"), JSON.stringify(map));
await writeFile(join(travel, "cities.v1.json"), JSON.stringify(cities));
const api = join(root, "..", "api", "src", "family_api", "data");
await writeFile(join(api, "countries.json"), `${JSON.stringify([...known].sort())}\n`);
const names = countries.map(({ code, name }) => [code, name]).sort(([a], [b]) => (a < b ? -1 : 1));
await writeFile(join(api, "country_names.json"), `${JSON.stringify(Object.fromEntries(names))}\n`);
console.log(`${countries.length} countries (${countries.filter((c) => !c.path).length} points), ${cities.length} cities`);

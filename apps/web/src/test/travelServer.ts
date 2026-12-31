import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vi } from "vitest";

import type { Place } from "@/lib/travel/places";

const file = (name: string) => readFileSync(join(process.cwd(), "public/travel", name), "utf8");
export const MAP = JSON.parse(file("map.v1.json"));
export const CITIES = JSON.parse(file("cities.v1.json"));

export const place = (id: string, status: Place["status"], country_code: string, more: Partial<Place> = {}): Place => ({
  id, status, country_code, city: null, latitude: null, longitude: null, year: null, ...more,
});

/** Travel's API and its two files, in memory, behind `fetch`. */
export function travelServer(places: Place[] = []) {
  const state = {
    places, fail: false, mapFails: false,
    files: [] as string[],
    calls: [] as { method: string; path: string; body: unknown }[],
  };
  let next = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.startsWith("/travel/")) {
      state.files.push(url);
      if (state.mapFails) return new Response("", { status: 500 });
      return Response.json(url.includes("map") ? MAP : CITIES);
    }
    const method = init?.method ?? "GET";
    const path = url.replace("/api/proxy/me/hub/travel/places", "");
    if (method === "GET") return Response.json(state.places);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    state.calls.push({ method, path, body });
    if (state.fail) return Response.json({ type: "x", title: "No se pudo" }, { status: 500 });
    const id = path.slice(1);
    if (method === "DELETE") {
      state.places = state.places.filter((one) => one.id !== id);
      return new Response(null, { status: 204 });
    }
    if (body.status === "home") {
      state.places = state.places.map((one) => (one.status === "home" ? { ...one, status: "visited" } : one));
    }
    if (method === "PATCH") {
      state.places = state.places.map((one) => (one.id === id ? { ...one, ...body } : one));
      return Response.json(state.places.find((one) => one.id === id));
    }
    const saved = place(`saved-${++next}`, body.status, body.country_code, body);
    state.places = [...state.places, saved];
    return Response.json(saved, { status: 201 });
  });
  return state;
}

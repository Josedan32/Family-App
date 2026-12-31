"use client";

import { useMemo, useState } from "react";

import { Panel } from "@/components/personalFinance/Panel";
import { IconChevronRight } from "@/components/ui/Icons";
import { Segmented } from "@/components/ui/Segmented";
import type { TravelMap } from "@/lib/travel/map";
import { groupByCountry, type CountryStatus, type Place } from "@/lib/travel/places";

const SIDES = [
  { value: "visited", label: "Estuve" },
  { value: "wish", label: "Quiero ir" },
] as const;

const EMPTY: Record<CountryStatus, string> = {
  visited: "Aún no has marcado dónde estuviste.",
  wish: "Aún no has marcado a dónde quieres ir.",
};

const detail = (place: Place) => (place.status === "home" ? "Vivo aquí" : place.year);

/** Everything the map shows, for who cannot use it. */
export function PlaceList({
  map,
  places,
  onOpen,
}: {
  map: TravelMap;
  places: Place[];
  onOpen: (code: string) => void;
}) {
  const [side, setSide] = useState<CountryStatus>("visited");
  const groups = useMemo(() => groupByCountry(places, map, side), [places, map, side]);
  return (
    // `isolate`: otherwise the browser goes over every row on each frame of the map.
    <Panel title="Tus lugares" className="isolate">
      <Segmented label="Qué lugares" options={SIDES} value={side} onChange={setSide} />
      {groups.length ? (
        <ul key={side} className="tonal-in flex flex-col divide-y divide-border">
          {groups.map(({ code, name, places: own }) => {
            const whole = own.filter((place) => !place.city).map(detail).filter(Boolean);
            const cities = own.filter((place) => place.city);
            return (
              <li key={code} className="py-1">
                <button
                  type="button"
                  onClick={() => onOpen(code)}
                  className="hub-row hub-press flex min-h-11 w-full items-center gap-2 rounded-xl px-2 text-left"
                >
                  <span className="min-w-0 flex-1 break-words text-sm font-medium">{name}</span>
                  {whole.length ? (
                    <span className="tabular text-xs text-text-muted">{whole.join(", ")}</span>
                  ) : null}
                  <IconChevronRight className="flex-none text-text-muted" />
                </button>
                {cities.length ? (
                  <ul className="flex flex-col gap-1 pb-2 pl-4 pr-2">
                    {cities.map((place) => (
                      <li
                        key={place.id}
                        className="flex justify-between gap-2 text-sm text-text-muted"
                      >
                        <span className="min-w-0 break-words">{place.city}</span>
                        <span className="tabular flex-none text-xs leading-5">{detail(place)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p key={side} className="tonal-in py-4 text-sm text-text-muted">{EMPTY[side]}</p>
      )}
    </Panel>
  );
}

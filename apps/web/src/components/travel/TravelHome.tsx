"use client";

import { useState } from "react";

import { Panel } from "@/components/personalFinance/Panel";
import { AddButton } from "@/components/ui/AddButton";
import { CONTINENTS, type TravelMap } from "@/lib/travel/map";
import { countryStatuses, figures, isSamePlace, type NewPlace, type Place } from "@/lib/travel/places";

import { AddPlaceSheet } from "./AddPlaceSheet";
import { CountryCard } from "./CountryCard";
import { PlaceList } from "./PlaceList";
import { isPending, usePlaces, useTravelChanges, useTravelMap } from "./useTravel";
import { WorldMap } from "./WorldMap";

/** How much of each continent has been seen. */
function ByContinent({ map, places }: { map: TravelMap; places: Place[] }) {
  const statuses = countryStatuses(places);
  return (
    <Panel title="Por continente">
      <ul className="flex flex-col gap-3 lg:grid lg:grid-cols-5">
        {CONTINENTS.map((continent) => {
          const all = map.countries.filter((country) => country.continent === continent);
          const been = all.filter(({ code }) => statuses.get(code) === "visited").length;
          return (
            <li key={continent} className="flex flex-col gap-1 text-sm">
              <span className="flex justify-between gap-2 lg:flex-col lg:gap-0">
                <span className="font-medium">{continent}</span>
                <span className="tabular text-text-muted">{been} de {all.length}</span>
              </span>
              <span aria-hidden="true" className="h-1.5 rounded-full bg-surface-sunken">
                <span
                  className="block h-full rounded-full bg-brand"
                  // One country out of fifty still has to be seen.
                  style={{ width: been ? `${Math.max((been / all.length) * 100, 4)}%` : 0 }}
                />
              </span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Figures({ map, places }: { map: TravelMap; places: Place[] }) {
  const { countries, cities, continents, wishes } = figures(places, map);
  const all = [
    ["Países", countries], ["Ciudades", cities],
    ["Continentes", `${continents} de ${CONTINENTS.length}`], ["Quiero ir", wishes],
  ];
  return (
    <dl className="hub-card grid grid-cols-4 gap-2 p-4 lg:grid-cols-2 lg:gap-x-4 lg:gap-y-5 lg:p-5">
      {all.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col-reverse justify-end">
          <dt className="break-words text-xs text-text-muted">{label}</dt>
          <dd className="tabular text-[1.375rem] font-bold leading-7 lg:text-[1.75rem] lg:leading-8">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface Adding {
  open: boolean;
  /** `null` is any country. */
  country: string | null;
  /** How many times it was opened: each one starts over. */
  turn: number;
}

function Travel({
  map,
  places,
  year,
  adding,
  onAdd,
  onAdded,
}: {
  map: TravelMap;
  places: Place[];
  year: number;
  adding: Adding;
  onAdd: (country: string) => void;
  onAdded: () => void;
}) {
  const changes = useTravelChanges();
  const [selected, setSelected] = useState<string | null>(null);
  const country = map.countries.find(({ code }) => code === selected);

  function save(place: NewPlace) {
    const wish = places.find((one) => one.status === "wish" && isSamePlace(one, place));
    if (wish && place.status !== "wish" && !isPending(wish)) {
      changes.edit(wish.id, { status: place.status, year: place.year });
    } else {
      changes.create(place);
    }
  }

  return (
    <>
      <div
        className={`grid items-start gap-4 ${places.length || country ? "lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr]" : ""}`}
      >
        <div data-tour="travel.map" className="min-w-0">
          <WorldMap map={map} places={places} selected={selected} onSelect={setSelected} />
        </div>
        <div className="flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {country ? (
            <CountryCard
              key={country.code}
              country={country}
              places={places.filter((place) => place.country_code === country.code)}
              currentYear={year}
              changes={changes}
              onAddCity={() => onAdd(country.code)}
              onClose={() => setSelected(null)}
            />
          ) : null}
          {places.length ? (
            <>
              <Figures map={map} places={places} />
              <PlaceList map={map} places={places} onOpen={setSelected} />
            </>
          ) : null}
        </div>
        {/* Last on a phone; under the map where there are two columns. */}
        {places.length ? (
          <div className="min-w-0 lg:col-start-1">
            <ByContinent map={map} places={places} />
          </div>
        ) : null}
      </div>
      <AddPlaceSheet
        open={adding.open}
        turn={adding.turn}
        country={adding.country ?? undefined}
        map={map}
        places={places}
        currentYear={year}
        onSave={save}
        onClose={onAdded}
      />
    </>
  );
}

export function TravelHome({ year }: { year: number }) {
  const map = useTravelMap();
  const places = usePlaces();
  // It keeps its country while it slides out.
  const [adding, setAdding] = useState<Adding>({ open: false, country: null, turn: 0 });
  const add = (country: string | null) =>
    setAdding(({ turn }) => ({ open: true, country, turn: turn + 1 }));

  const ready = map.data && places.data;
  const failed = !ready && [map, places].some((query) => query.isError || query.isPaused);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[1.75rem] font-bold leading-9 tracking-tight">Viajes</h1>
        {ready ? (
          <AddButton tour="travel.add" onClick={() => add(null)}>Agregar lugar</AddButton>
        ) : null}
      </div>
      {ready ? (
        <Travel
          map={map.data}
          places={places.data}
          year={year}
          adding={adding}
          onAdd={add}
          onAdded={() => setAdding((last) => ({ ...last, open: false }))}
        />
      ) : (
        <Panel
          title="Mapa"
          minHeight="24rem"
          loading={!failed}
          error={failed}
          onRetry={() => {
            if (!map.data) void map.refetch();
            if (!places.data) void places.refetch();
          }}
        />
      )}
    </div>
  );
}

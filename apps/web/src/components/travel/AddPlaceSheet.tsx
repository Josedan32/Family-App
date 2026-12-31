"use client";

import { useDeferredValue, useMemo, useState } from "react";

import { SelectField } from "@/components/gym/SelectField";
import { Button } from "@/components/ui/Button";
import { SearchField } from "@/components/ui/filters";
import { Input } from "@/components/ui/Input";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet } from "@/components/ui/Sheet";
import type { TravelMap } from "@/lib/travel/map";
import {
  isSamePlace, STATUS_LABELS, yearError, type NewPlace, type Place, type PlaceStatus,
} from "@/lib/travel/places";
import { searchPlaces } from "@/lib/travel/search";

import { useCities } from "./useTravel";

const STATUSES = (["visited", "wish", "home"] as const).map((value) => ({
  value, label: STATUS_LABELS[value],
}));

type Chosen = Pick<NewPlace, "country_code" | "city" | "latitude" | "longitude"> & {
  /** Written by hand: it may still need a country. */
  unlisted?: boolean;
};

function Form({
  map,
  places,
  country,
  currentYear,
  onSave,
}: {
  map: TravelMap;
  places: Place[];
  country?: string;
  currentYear: number;
  onSave: (place: NewPlace) => void;
}) {
  const cities = useCities();
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [status, setStatus] = useState<PlaceStatus>("visited");
  const [year, setYear] = useState("");
  const [tried, setTried] = useState(false);

  // Typing stays fluid on a slow phone: the results may come a moment later.
  const searched = useDeferredValue(query);
  const found = useMemo(
    () => searchPlaces(searched, map, cities.data ?? [], country),
    [searched, map, cities.data, country],
  );
  const nameOf = (code: string) => map.countries.find((one) => one.code === code)?.name ?? "";

  if (!chosen) {
    const typed = query.trim();
    return (
      <div className="flex flex-col gap-3">
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder={country ? `Buscar ciudad de ${nameOf(country)}` : "Buscar país o ciudad"}
        />
        {cities.isError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-text-muted">
            <p>No pudimos cargar las ciudades.</p>
            <Button type="button" variant="ghost" onClick={() => void cities.refetch()}>
              Reintentar
            </Button>
          </div>
        ) : null}
        <p role="status" className="text-xs text-text-muted">
          {!typed ? "Escribe el nombre: sin tildes también sirve."
            : cities.isPending ? "Cargando ciudades…"
            : found.length ? "" : "No está en la lista."}
        </p>
        <ul className="flex flex-col divide-y divide-border">
          {found.map((one, index) => (
            <li key={`${one.countryCode}-${one.city}-${index}`}>
              <button
                type="button"
                onClick={() =>
                  setChosen({
                    country_code: one.countryCode, city: one.city,
                    latitude: one.latitude, longitude: one.longitude,
                  })
                }
                className="hub-row hub-press flex min-h-[52px] w-full flex-col justify-center rounded-xl px-2 py-2 text-left"
              >
                <span className="text-sm font-medium">{one.city ?? one.countryName}</span>
                <span className="text-xs text-text-muted">
                  {one.city ? [one.region, one.countryName].filter(Boolean).join(", ") : "País"}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {typed.length > 1 && !cities.isPending ? (
          <button
            type="button"
            onClick={() =>
              setChosen({
                country_code: country ?? "", city: typed.slice(0, 120),
                latitude: null, longitude: null, unlisted: true,
              })
            }
            className="hub-press min-h-11 self-start rounded-full bg-brand-tint px-4 text-left text-sm font-semibold text-brand"
          >
            Usar “{typed}” como ciudad
          </button>
        ) : null}
      </div>
    );
  }

  const problems = {
    country: chosen.country_code ? null : "Elige el país",
    year: status === "visited" ? yearError(year, currentYear) : null,
    // A visit can be repeated: each one is a trip.
    repeated: status !== "visited"
      && places.some((place) => place.status === status && isSamePlace(place, chosen))
      ? `Ya está en ${STATUS_LABELS[status]}` : null,
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (Object.values(problems).some(Boolean)) return;
        const { country_code, city, latitude, longitude } = chosen;
        onSave({
          status, country_code, city, latitude, longitude,
          year: status === "visited" && year ? Number(year) : null,
        });
      }}
    >
      <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-sunken p-3">
        <div className="min-w-0 break-words">
          <p className="font-semibold">{chosen.city ?? nameOf(chosen.country_code)}</p>
          {chosen.unlisted ? (
            <p className="text-xs text-text-muted">Se guarda sin punto en el mapa</p>
          ) : chosen.city ? (
            <p className="text-xs text-text-muted">{nameOf(chosen.country_code)}</p>
          ) : null}
        </div>
        <Button type="button" variant="ghost" onClick={() => setChosen(null)}>
          Cambiar
        </Button>
      </div>
      {chosen.unlisted && !country ? (
        <SelectField
          label="País"
          value={chosen.country_code}
          onChange={(country_code) => setChosen({ ...chosen, country_code })}
          error={(tried && problems.country) || undefined}
        >
          <option value="">Elige uno</option>
          {map.countries.map(({ code, name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </SelectField>
      ) : null}
      <Segmented label="Estado" options={STATUSES} value={status} onChange={setStatus} />
      {status === "visited" ? (
        <Input
          label="Año (opcional)"
          inputMode="numeric"
          maxLength={4}
          value={year}
          onChange={(event) => setYear(event.target.value.trim())}
          error={(tried && problems.year) || undefined}
        />
      ) : null}
      {tried && problems.repeated ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {problems.repeated}
        </p>
      ) : null}
      <Button type="submit" className="hub-press !rounded-xl">
        Guardar
      </Button>
    </form>
  );
}

export function AddPlaceSheet({
  open,
  turn,
  onClose,
  onSave,
  ...form
}: {
  open: boolean;
  /** Changes each time it opens, so nothing of the last place is left. */
  turn: number;
  onClose: () => void;
  map: TravelMap;
  places: Place[];
  /** Only its cities, when it was opened from a country. */
  country?: string;
  currentYear: number;
  onSave: (place: NewPlace) => void;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={form.country ? "Agregar ciudad" : "Agregar lugar"}
      animated
      tall
    >
      <Form
        key={turn}
        {...form}
        onSave={(place) => {
          onSave(place);
          onClose();
        }}
      />
    </Sheet>
  );
}

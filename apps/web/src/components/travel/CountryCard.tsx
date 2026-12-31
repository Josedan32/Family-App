"use client";

import { useEffect, useRef, useState } from "react";

import { Panel } from "@/components/personalFinance/Panel";
import { IconClose, IconPlus } from "@/components/ui/Icons";
import type { Country } from "@/lib/travel/map";
import { STATUS_LABELS, yearError, type Place } from "@/lib/travel/places";

import { isPending, type TravelChanges } from "./useTravel";

const PILL =
  "hub-press flex min-h-11 items-center gap-1 rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand disabled:opacity-50";

/** Saved when leaving it, as there is nothing else to fill in. */
function YearField({
  name,
  value,
  currentYear,
  disabled,
  onSave,
}: {
  name: string;
  value: number | null;
  currentYear: number;
  disabled: boolean;
  onSave: (year: number | null) => void;
}) {
  const saved = value === null ? "" : String(value);
  const [text, setText] = useState(saved);
  const [error, setError] = useState<string | null>(null);

  function save() {
    const problem = yearError(text, currentYear);
    setError(problem);
    if (!problem && text !== saved) onSave(text ? Number(text) : null);
  }

  return (
    <label className="flex flex-col gap-1">
      <span className="sr-only">Año de {name}</span>
      <input
        inputMode="numeric"
        maxLength={4}
        placeholder="Año"
        value={text}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        onChange={(event) => setText(event.target.value.trim())}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") save();
        }}
        className={`tabular min-h-11 w-20 border px-3 text-base placeholder:text-text-muted ${
          error ? "border-danger" : "border-outline"
        }`}
      />
      {error ? (
        <span role="alert" className="text-xs font-medium text-danger">
          {error}
        </span>
      ) : null}
    </label>
  );
}

function PlaceRow({
  place,
  name,
  currentYear,
  changes,
}: {
  place: Place;
  name: string;
  currentYear: number;
  changes: TravelChanges;
}) {
  const waiting = isPending(place);
  return (
    <li className="flex flex-wrap items-center gap-2 py-2">
      <div className="min-w-0 flex-auto break-words">
        <p className="text-sm font-medium">{place.city ?? "Todo el país"}</p>
        <p className="text-xs text-text-muted">{STATUS_LABELS[place.status]}</p>
      </div>
      {place.status === "visited" ? (
        <YearField
          key={place.year}
          name={name}
          value={place.year}
          currentYear={currentYear}
          disabled={waiting}
          onSave={(year) => changes.edit(place.id, { year })}
        />
      ) : null}
      {place.status === "wish" ? (
        <button
          type="button"
          aria-label={`Ya fui a ${name}`}
          disabled={waiting}
          onClick={() => changes.edit(place.id, { status: "visited" })}
          className={PILL}
        >
          Ya fui
        </button>
      ) : null}
      <button
        type="button"
        aria-label={`Quitar ${name}`}
        disabled={waiting}
        onClick={() => changes.remove(place, name)}
        className="min-h-11 px-2 text-sm font-semibold text-text-muted active:text-text disabled:opacity-50"
      >
        Quitar
      </button>
    </li>
  );
}

/** One country: what it holds, and what can be said of it in one tap. */
export function CountryCard({
  country,
  places,
  currentYear,
  changes,
  onAddCity,
  onClose,
}: {
  country: Country;
  places: Place[];
  currentYear: number;
  changes: TravelChanges;
  onAddCity: () => void;
  onClose: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  // It opens far from the row that was pressed: the focus goes with it, and back.
  useEffect(() => {
    const opener = document.activeElement;
    card.current?.focus({ preventScroll: true });
    card.current?.scrollIntoView({ block: "nearest" });
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  const been = places.some((place) => place.status !== "wish");
  const wished = places.some((place) => place.status === "wish" && !place.city);
  const mark = (status: "visited" | "wish") =>
    changes.create({
      status, country_code: country.code, city: null, latitude: null, longitude: null, year: null,
    });

  return (
    <div
      ref={card}
      tabIndex={-1}
      className="scroll-mb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] scroll-mt-[calc(5.25rem+env(safe-area-inset-top,0px))] rounded-[20px] outline-none"
    >
      <Panel
        title={country.name}
        note={country.continent}
        className="hub-enter-fast"
        action={
          <button
            type="button"
            aria-label={`Cerrar ${country.name}`}
            onClick={onClose}
            className="-my-2 -mr-3 flex h-11 w-11 flex-none items-center justify-center text-text-muted"
          >
            <IconClose />
          </button>
        }
      >
        {places.length ? (
          <ul className="flex flex-col divide-y divide-border">
            {places.map((place) => (
              <PlaceRow
                key={place.id}
                place={place}
                name={place.city ?? country.name}
                currentYear={currentYear}
                changes={changes}
              />
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {been || wished ? null : (
            <>
              <button type="button" onClick={() => mark("visited")} className={PILL}>
                Estuve aquí
              </button>
              <button type="button" onClick={() => mark("wish")} className={PILL}>
                Quiero ir
              </button>
            </>
          )}
          <button type="button" onClick={onAddCity} className={PILL}>
            <IconPlus className="text-base" />
            Agregar ciudad
          </button>
        </div>
      </Panel>
    </div>
  );
}

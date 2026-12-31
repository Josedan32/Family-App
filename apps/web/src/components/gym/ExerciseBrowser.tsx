"use client";

import { useMemo, useState } from "react";

import { AddButton } from "@/components/ui/AddButton";
import { SearchField } from "@/components/ui/filters";
import {
  CATEGORY_LABEL,
  EQUIPMENT_LABEL,
  filterExercises,
  MUSCLE_LABEL,
  NO_EXERCISE_FILTERS,
  searchExercises,
  type ExerciseFilters,
  type ExerciseOption,
} from "@/lib/gym/exercises";

import { LabelOptions } from "./SelectField";
import { PILL } from "./styles";

/** There are more than a thousand: a screenful or two at a time. */
const PAGE = 40;

const FILTERS = [
  { name: "muscle", label: "Músculo", labels: MUSCLE_LABEL },
  { name: "equipment", label: "Equipo", labels: EQUIPMENT_LABEL },
  { name: "category", label: "Tipo", labels: CATEGORY_LABEL },
] as const;

export function exerciseCount(count: number): string {
  return count === 1 ? "1 ejercicio" : `${count} ejercicios`;
}

/** What every row says of an exercise. */
export function ExerciseLabel({ exercise }: { exercise: ExerciseOption }) {
  const details = [
    MUSCLE_LABEL[exercise.muscles[0]],
    EQUIPMENT_LABEL[exercise.equipment],
    exercise.customExerciseId ? "Tuyo" : exercise.nameEn,
  ];
  return (
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-medium">{exercise.name}</span>
      <span className="block text-xs text-text-muted">{details.join(" · ")}</span>
    </span>
  );
}

/** A list that grows when asked. */
export function Results({
  exercises,
  cards = false,
  children,
}: {
  exercises: ExerciseOption[];
  cards?: boolean;
  children: (exercise: ExerciseOption) => React.ReactNode;
}) {
  const [shown, setShown] = useState(PAGE);
  if (!exercises.length) {
    return <p className="py-8 text-center text-sm text-text-muted">Ningún ejercicio coincide.</p>;
  }
  return (
    <>
      <ul
        aria-label="Ejercicios"
        className={`grid lg:grid-cols-[repeat(auto-fill,minmax(18rem,1fr))] ${cards ? "gap-2" : "gap-x-4"}`}
      >
        {exercises.slice(0, shown).map((exercise) => (
          <li key={exercise.id} className={cards ? "rounded-2xl bg-surface" : undefined}>
            {children(exercise)}
          </li>
        ))}
      </ul>
      {exercises.length > shown ? (
        <button
          type="button"
          onClick={() => setShown(shown + PAGE)}
          className={`${PILL} self-center`}
        >
          Ver más
        </button>
      ) : null}
    </>
  );
}

/** Search, filters and results. Each screen decides what a row does. */
export function ExerciseBrowser({
  exercises,
  muscle,
  onMuscle,
  above,
  onCreate,
  split = false,
  children,
}: {
  exercises: ExerciseOption[];
  /** Kept by the screen, if it has somewhere else to choose it. */
  muscle?: string | null;
  onMuscle?: (muscle: string | null) => void;
  /** Another way to filter, over the results. */
  above?: React.ReactNode;
  /** Gets what was searched: likely the name of the one that is missing. */
  onCreate: (search: string) => void;
  /** A whole page: the filters stay beside the results, or over them on a phone. */
  split?: boolean;
  children: (exercise: ExerciseOption) => React.ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [own, setOwn] = useState<ExerciseFilters>(NO_EXERCISE_FILTERS);
  const filters = useMemo(
    () => (muscle === undefined ? own : { ...own, muscle }),
    [own, muscle],
  );
  const setFilters = (next: ExerciseFilters) => {
    setOwn(next);
    if (next.muscle !== filters.muscle) onMuscle?.(next.muscle);
  };
  const found = useMemo(
    () => searchExercises(filterExercises(exercises, filters), query),
    [exercises, filters, query],
  );
  const set = (name: keyof ExerciseFilters, value: string | null) =>
    setFilters({ ...filters, [name]: value });
  const filtered = FILTERS.some(({ name }) => filters[name]);

  return (
    <div
      className={
        split
          ? "flex min-w-0 flex-col gap-4"
          : "flex min-w-0 flex-col gap-3"
      }
    >
      <div
        className={
          split
            ? "hub-card sticky top-[calc(4.25rem+env(safe-area-inset-top,0px))] z-10 flex max-h-[70dvh] flex-col gap-2 overflow-y-auto p-2 md:top-2 md:flex-row md:flex-wrap md:items-center has-[[data-body-map]]:static has-[[data-body-map]]:max-h-none"
            : "contents"
        }
      >
      <div className={split ? "md:min-w-[12rem] md:flex-1" : "contents"}>
        <SearchField value={query} onChange={setQuery} placeholder="Buscar ejercicio" />
      </div>
      <div className={`grid grid-cols-3 gap-2 md:flex md:flex-wrap`}>
        {FILTERS.map(({ name, label, labels }) => (
          <select
            key={name}
            aria-label={label}
            value={filters[name] ?? ""}
            onChange={(event) => set(name, event.target.value || null)}
            className={`min-h-11 w-full min-w-0 rounded-full border px-2 text-base md:min-h-9 md:px-3 md:!text-sm ${split ? "md:w-32" : "md:w-44"} ${
              filters[name] ? "border-brand bg-brand-tint font-semibold text-brand" : "border-outline bg-surface"
            }`}
          >
            <option value="">{label}</option>
            <LabelOptions labels={labels} />
          </select>
        ))}
        {filtered ? (
          <button
            type="button"
            onClick={() => setFilters(NO_EXERCISE_FILTERS)}
            className="hub-press min-h-11 rounded-full px-4 text-sm font-semibold text-brand sm:col-start-3"
          >
            Limpiar
          </button>
        ) : null}
      </div>
      {above}
      </div>
      <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-xs text-text-muted">
          {exerciseCount(found.length)}
        </p>
        <AddButton onClick={() => onCreate(query.trim())}>Crear ejercicio</AddButton>
      </div>
      {/* Another list starts again from its top. */}
      <Results key={JSON.stringify([query, filters])} exercises={found} cards={split}>
        {children}
      </Results>
      </div>
    </div>
  );
}

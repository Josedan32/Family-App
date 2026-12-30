"use client";

import { useMemo, useState } from "react";

import { AddButton } from "@/components/ui/AddButton";
import { ActiveFilters, FilterButton, SearchField } from "@/components/ui/filters";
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

import { LabelOptions, SelectField } from "./SelectField";

/** There are nearly a thousand: a screenful or two at a time. */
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

function Results({
  exercises,
  children,
}: {
  exercises: ExerciseOption[];
  children: (exercise: ExerciseOption) => React.ReactNode;
}) {
  const [shown, setShown] = useState(PAGE);
  if (!exercises.length) {
    return <p className="py-8 text-center text-sm text-text-muted">Ningún ejercicio coincide.</p>;
  }
  return (
    <>
      <ul aria-label="Ejercicios" className="grid gap-x-4 lg:grid-cols-[repeat(auto-fill,minmax(22rem,1fr))]">
        {exercises.slice(0, shown).map((exercise) => (
          <li key={exercise.id}>{children(exercise)}</li>
        ))}
      </ul>
      {exercises.length > shown ? (
        <button
          type="button"
          onClick={() => setShown(shown + PAGE)}
          className="hub-press min-h-11 self-center rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand"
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
  onCreate,
  children,
}: {
  exercises: ExerciseOption[];
  /** Gets what was searched: likely the name of the one that is missing. */
  onCreate: (search: string) => void;
  children: (exercise: ExerciseOption) => React.ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<ExerciseFilters>(NO_EXERCISE_FILTERS);
  const [open, setOpen] = useState(false);
  const found = useMemo(
    () => searchExercises(filterExercises(exercises, filters), query),
    [exercises, filters, query],
  );
  const set = (name: keyof ExerciseFilters, value: string | null) =>
    setFilters({ ...filters, [name]: value });
  const active = FILTERS.flatMap(({ name, labels }) => {
    const value = filters[name];
    if (!value) return [];
    const label = (labels as Record<string, string>)[value];
    return [{ key: name, label, onRemove: () => set(name, null) }];
  });

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center gap-2">
        <SearchField value={query} onChange={setQuery} placeholder="Buscar ejercicio" />
        <FilterButton count={active.length} expanded={open} onClick={() => setOpen(!open)} />
      </div>
      {open ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {FILTERS.map(({ name, label, labels }) => (
            <SelectField
              key={name}
              label={label}
              value={filters[name] ?? ""}
              onChange={(value) => set(name, value || null)}
            >
              <option value="">Todos</option>
              <LabelOptions labels={labels} />
            </SelectField>
          ))}
        </div>
      ) : null}
      <ActiveFilters items={active} onClear={() => setFilters(NO_EXERCISE_FILTERS)} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-xs text-text-muted">
          {exerciseCount(found.length)}
        </p>
        <AddButton onClick={() => onCreate(query.trim())}>Crear ejercicio</AddButton>
      </div>
      {/* Another list starts again from its top. */}
      <Results key={JSON.stringify([query, filters])} exercises={found}>
        {children}
      </Results>
    </div>
  );
}

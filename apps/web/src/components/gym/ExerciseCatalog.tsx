"use client";

import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import { IconPencil } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { isMuscle, MUSCLE_LABEL, toOptions, type ExerciseOption } from "@/lib/gym/exercises";
import { addressWith } from "@/lib/urlPanel";

import { BodyMap } from "./BodyMap";
import { CustomExerciseSheet, type CustomExerciseDraft } from "./CustomExerciseSheet";
import { ExerciseBrowser } from "./ExerciseBrowser";
import { ExercisePreview } from "./ExercisePreview";
import { ExerciseRow } from "./ExerciseRow";
import { Loading } from "./Loading";
import { useExercises } from "./useGym";

export function ExerciseCatalog() {
  const asked = useSearchParams().get("musculo");
  const muscle = isMuscle(asked) ? asked : null;
  const [mapOpen, setMapOpen] = useState(false);
  // In the address, so coming back from an exercise finds the same list.
  const filter = (value: string | null) =>
    window.history.replaceState(null, "", addressWith({ musculo: value }));
  const { data, isLoading, isFetching, refetch } = useExercises();
  const exercises = useMemo(() => data && toOptions(data), [data]);
  const [draft, setDraft] = useState<CustomExerciseDraft | null>(null);
  const [preview, setPreview] = useState<ExerciseOption | null>(null);

  return (
    <>
      <h1 className="text-[1.75rem] font-bold leading-9 tracking-tight">Ejercicios</h1>
      {exercises && data ? (
        <div>
          <ExerciseBrowser
            split
            exercises={exercises}
            muscle={muscle}
            onMuscle={filter}
            above={
              <>
                <button
                  type="button"
                  aria-expanded={mapOpen}
                  onClick={() => setMapOpen(!mapOpen)}
                  className="hub-press min-h-11 self-start rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand md:min-h-9 md:self-center"
                >
                  {mapOpen ? "Ocultar el cuerpo" : "Elegir en el cuerpo"}
                </button>
                {mapOpen ? (
                  <div data-body-map className="tonal-in basis-full">
                    <BodyMap
                      selected={muscle}
                      describe={(one) => MUSCLE_LABEL[one]}
                      onPick={(one) => filter(one === muscle ? null : one)}
                    />
                  </div>
                ) : null}
              </>
            }
            onCreate={(name) => setDraft({ exercise: null, name })}
          >
            {(option) => {
              const own = data.custom.find((exercise) => exercise.id === option.customExerciseId);
              // Only their own can be changed: the catalog is the same for everyone.
              return (
                <ExerciseRow
                  exercise={option}
                  onPreview={setPreview}
                  onClick={() => (own ? setDraft({ exercise: own, name: own.name }) : setPreview(option))}
                  icon={own ? <IconPencil className="flex-none text-text-muted" /> : null}
                />
              );
            }}
          </ExerciseBrowser>
        </div>
      ) : isLoading && isFetching ? (
        <Loading />
      ) : (
        <LoadError onRetry={() => void refetch()} />
      )}
      <CustomExerciseSheet draft={draft} onClose={() => setDraft(null)} />
      <ExercisePreview linked exercise={preview} onClose={() => setPreview(null)} />
    </>
  );
}

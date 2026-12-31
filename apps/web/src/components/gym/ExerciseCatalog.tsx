"use client";

import { useMemo, useState } from "react";

import { IconPencil } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { toOptions, type ExerciseOption } from "@/lib/gym/exercises";

import { CustomExerciseSheet, type CustomExerciseDraft } from "./CustomExerciseSheet";
import { ExerciseBrowser } from "./ExerciseBrowser";
import { ExercisePreview } from "./ExercisePreview";
import { ExerciseRow } from "./ExerciseRow";
import { Loading } from "./Loading";
import { useExercises } from "./useGym";

export function ExerciseCatalog() {
  const { data, isLoading, isFetching, refetch } = useExercises();
  const exercises = useMemo(() => data && toOptions(data), [data]);
  const [draft, setDraft] = useState<CustomExerciseDraft | null>(null);
  const [preview, setPreview] = useState<ExerciseOption | null>(null);

  return (
    <>
      <h1 className="text-[1.75rem] font-bold leading-9 tracking-tight">Ejercicios</h1>
      {exercises && data ? (
        <div className="hub-card p-4">
          <ExerciseBrowser
            exercises={exercises}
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
      <ExercisePreview exercise={preview} onClose={() => setPreview(null)} />
    </>
  );
}

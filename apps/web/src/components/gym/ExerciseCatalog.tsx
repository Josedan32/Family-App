"use client";

import { useMemo, useState } from "react";

import { IconPencil } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { toOptions } from "@/lib/gym/exercises";

import { CustomExerciseSheet, type CustomExerciseDraft } from "./CustomExerciseSheet";
import { ExerciseBrowser, ExerciseLabel } from "./ExerciseBrowser";
import { Loading } from "./Loading";
import { useExercises } from "./useGym";

export function ExerciseCatalog() {
  const { data, isLoading, isFetching, refetch } = useExercises();
  const exercises = useMemo(() => data && toOptions(data), [data]);
  const [draft, setDraft] = useState<CustomExerciseDraft | null>(null);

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
              return own ? (
                <button
                  type="button"
                  onClick={() => setDraft({ exercise: own, name: own.name })}
                  className="hub-row hub-press flex min-h-[52px] w-full items-center gap-2 rounded-xl px-2 py-1 text-left"
                >
                  <ExerciseLabel exercise={option} />
                  <IconPencil className="flex-none text-text-muted" />
                </button>
              ) : (
                <div className="flex min-h-[52px] items-center px-2 py-1">
                  <ExerciseLabel exercise={option} />
                </div>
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
    </>
  );
}

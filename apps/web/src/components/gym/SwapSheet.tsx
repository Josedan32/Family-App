"use client";

import { LoadError } from "@/components/ui/LoadError";
import { Sheet } from "@/components/ui/Sheet";
import { MUSCLE_LABEL, toOptions, type ExerciseOption } from "@/lib/gym/exercises";
import { sameExercise, type Exercise } from "@/lib/gym/session";

import { Results } from "./ExerciseBrowser";
import { usePreview } from "./ExercisePreviews";
import { ExerciseRow } from "./ExerciseRow";
import { Loading } from "./Loading";
import { useExercises } from "./useGym";

export const toExercise = (option: ExerciseOption): Exercise => ({
  exercise_key: option.exerciseKey,
  custom_exercise_id: option.customExerciseId,
  name: option.name,
  measure: option.measure,
  equipment: option.equipment,
});

/** The others that train the same main muscle. */
export function SwapSheet({
  open,
  exercise,
  onClose,
  onPick,
}: {
  open: boolean;
  exercise: Exercise | undefined;
  onClose: () => void;
  onPick: (exercise: Exercise) => void;
}) {
  const preview = usePreview();
  const { data, isLoading, isFetching, refetch } = useExercises();
  const options = data && exercise ? toOptions(data) : [];
  const now = options.find((option) => exercise && sameExercise(toExercise(option), exercise));
  const others = options.filter((one) => one.id !== now?.id && one.muscles[0] === now?.muscles[0]);

  return (
    <Sheet animated tall open={open} onClose={onClose} title="Cambiar ejercicio">
      {!data ? (
        isLoading && isFetching ? <Loading /> : <LoadError onRetry={() => void refetch()} />
      ) : now && others.length ? (
        <>
          <p className="pb-2 text-sm text-text-muted">Del mismo músculo: {MUSCLE_LABEL[now.muscles[0]]}</p>
          <Results key={now.id} exercises={others}>
            {(option) => (
              <ExerciseRow
                exercise={option}
                onPreview={preview}
                onClick={() => onPick(toExercise(option))}
              />
            )}
          </Results>
        </>
      ) : (
        <p className="py-8 text-center text-sm text-text-muted">No hay otro del mismo músculo.</p>
      )}
    </Sheet>
  );
}

"use client";

import { useMemo, useState } from "react";

import { Button } from "@/components/ui/Button";
import { IconCheck, IconPlus } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { Sheet } from "@/components/ui/Sheet";
import { customOption, toOptions, type ExerciseOption } from "@/lib/gym/exercises";

import { CustomExerciseSheet, type CustomExerciseDraft } from "./CustomExerciseSheet";
import { exerciseCount, ExerciseBrowser } from "./ExerciseBrowser";
import { ExercisePreview } from "./ExercisePreview";
import { ExerciseRow } from "./ExerciseRow";
import { Loading } from "./Loading";
import { useExercises } from "./useGym";

/** The catalog in a sheet, to choose several at once. Mount a new one each time. */
export function ExercisePicker({
  open,
  single = false,
  onCreate,
  onClose,
  onPick,
}: {
  open: boolean;
  /** Takes the first one touched. */
  single?: boolean;
  /** Creates it somewhere else, instead of saving it from here. */
  onCreate?: (name: string) => void;
  onClose: () => void;
  /** In the order they were chosen. */
  onPick: (exercises: ExerciseOption[]) => void;
}) {
  const { data, isLoading, isFetching, refetch } = useExercises();
  const exercises = useMemo(() => data && toOptions(data), [data]);
  const [chosen, setChosen] = useState<ExerciseOption[]>([]);
  const [draft, setDraft] = useState<CustomExerciseDraft | null>(null);
  const [preview, setPreview] = useState<ExerciseOption | null>(null);

  return (
    <>
      <Sheet animated tall open={open} onClose={onClose} title={single ? "Elegir ejercicio" : "Agregar ejercicios"}>
        {exercises ? (
          <>
            <ExerciseBrowser
              exercises={exercises}
              onCreate={onCreate ?? ((name) => setDraft({ exercise: null, name }))}
            >
              {(option) => {
                const picked = chosen.some(({ id }) => id === option.id);
                return (
                  <ExerciseRow
                    exercise={option}
                    onPreview={setPreview}
                    pressed={single ? undefined : picked}
                    onClick={() =>
                      single
                        ? onPick([option])
                        : setChosen(
                            picked
                              ? chosen.filter(({ id }) => id !== option.id)
                              : [...chosen, option],
                          )
                    }
                    icon={
                      picked ? (
                        <IconCheck className="flex-none text-lg text-brand" />
                      ) : (
                        <IconPlus className="flex-none text-lg text-text-muted" />
                      )
                    }
                  />
                );
              }}
            </ExerciseBrowser>
            {single ? null : (
              <div className="sticky -bottom-4 -mx-4 mt-3 bg-bg px-4 py-3">
                <Button
                  type="button"
                  disabled={!chosen.length}
                  onClick={() => onPick(chosen)}
                  className="hub-press w-full !rounded-xl"
                >
                  {chosen.length ? `Agregar ${exerciseCount(chosen.length)}` : "Elige uno o varios"}
                </Button>
              </div>
            )}
          </>
        ) : isLoading && isFetching ? (
          <Loading />
        ) : (
          <LoadError onRetry={() => void refetch()} />
        )}
      </Sheet>
      <CustomExerciseSheet
        stacked
        draft={draft}
        onClose={() => setDraft(null)}
        onSaved={(exercise) => setChosen([...chosen, customOption(exercise)])}
      />
      {/* Going back closes the list, and what is over it. */}
      <ExercisePreview exercise={open ? preview : null} onClose={() => setPreview(null)} />
    </>
  );
}

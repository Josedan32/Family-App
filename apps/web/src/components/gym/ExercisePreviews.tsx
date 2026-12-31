"use client";

import { createContext, useContext, useMemo, useState } from "react";

import { IconDumbbell } from "@/components/ui/Icons";
import { toOptions, type ExerciseOption } from "@/lib/gym/exercises";
import { useLongPress } from "@/lib/longPress";

import { ExercisePreview } from "./ExercisePreview";
import { ThumbButton } from "./ExerciseThumb";
import { useExercises } from "./useGym";

interface Previews {
  /** By key or by own id. Empty until the catalog arrives. */
  known: Map<string, ExerciseOption>;
  show: (exercise: ExerciseOption) => void;
}

const Context = createContext<Previews>({ known: new Map(), show: () => undefined });

export const usePreview = () => useContext(Context).show;

/** Around a screen whose exercises can show how they are done. */
export function ExercisePreviews({ children }: { children: React.ReactNode }) {
  const { data } = useExercises();
  const [preview, setPreview] = useState<ExerciseOption | null>(null);
  const value = useMemo(
    () => ({
      known: new Map(data ? toOptions(data).map((option) => [option.id, option]) : []),
      show: setPreview,
    }),
    [data],
  );
  return (
    <Context.Provider value={value}>
      {children}
      {/* Last, to open over any sheet of the screen. */}
      <ExercisePreview linked exercise={preview} onClose={() => setPreview(null)} />
    </Context.Provider>
  );
}

/** The drawing of a saved exercise. Without the catalog, an icon keeps its place. */
export function LineThumb({ exerciseId }: { exerciseId: string | null }) {
  const { known, show } = useContext(Context);
  const exercise = exerciseId === null ? undefined : known.get(exerciseId);
  return exercise ? (
    <ThumbButton exercise={exercise} onPreview={show} />
  ) : (
    <span className="flex h-11 w-11 flex-none items-center justify-center rounded-full border border-border bg-white text-neutral-500">
      <IconDumbbell className="h-1/2 w-1/2" />
    </span>
  );
}

/** What is said of an exercise, next to its drawing. Holding it opens the preview too. */
export function WithDrawing({
  exerciseId,
  children,
}: {
  exerciseId: string | null;
  children: React.ReactNode;
}) {
  const { known, show } = useContext(Context);
  const exercise = exerciseId === null ? undefined : known.get(exerciseId);
  const hold = useLongPress(() => exercise && show(exercise));
  return (
    <div
      {...(exercise ? hold : null)}
      className={`flex min-w-0 flex-1 items-center gap-3 ${exercise ? "hub-hold" : ""}`}
    >
      <LineThumb exerciseId={exerciseId} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

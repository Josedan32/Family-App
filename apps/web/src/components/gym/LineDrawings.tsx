"use client";

import { useEffect, useMemo, useReducer, useState } from "react";
import { createPortal } from "react-dom";

import { toOptions, type ExerciseOption } from "@/lib/gym/exercises";
import type { DraftLine } from "@/lib/gym/routineDraft";

import { ExercisePreview } from "./ExercisePreview";
import { ThumbButton } from "./ExerciseThumb";
import { useExercises } from "./useGym";

/** For the list: the room each card leaves for its drawing. */
export const WITH_DRAWINGS = "[&>li]:relative [&>li>div:first-child]:pl-12";

/**
 * The drawing of each exercise of a routine, put inside its card from here:
 * the card itself is being changed elsewhere, and does not know about them.
 */
export function LineDrawings({ list, lines }: { list: HTMLElement | null; lines: DraftLine[] }) {
  const { data } = useExercises();
  const known = useMemo(
    () => new Map(data ? toOptions(data).map((option) => [option.id, option]) : []),
    [data],
  );
  const [preview, setPreview] = useState<ExerciseOption | null>(null);

  // A card only exists after the render that adds it.
  const [, drawAgain] = useReducer((times: number) => times + 1, 0);
  useEffect(() => {
    if (!list) return;
    const observer = new MutationObserver(drawAgain);
    observer.observe(list, { childList: true });
    return () => observer.disconnect();
  }, [list]);

  return (
    <>
      {lines.map((line) => {
        const exercise = known.get(line.exerciseKey ?? line.customExerciseId ?? "");
        const card = list?.querySelector(`[data-move="${line.id}:1"]`)?.closest("li");
        return exercise && card
          ? createPortal(
              <ThumbButton
                exercise={exercise}
                onPreview={setPreview}
                className="absolute left-2 top-3"
              />,
              card,
              line.id,
            )
          : null;
      })}
      <ExercisePreview exercise={preview} onClose={() => setPreview(null)} />
    </>
  );
}

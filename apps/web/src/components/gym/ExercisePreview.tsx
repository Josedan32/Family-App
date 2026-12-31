"use client";

import Link from "next/link";
import { useState } from "react";

import { Sheet } from "@/components/ui/Sheet";
import type { ExerciseOption } from "@/lib/gym/exercises";
import { exerciseHref } from "@/lib/gym/progress";

import { Drawings, Facts, Guide } from "./ExerciseDetails";

/** How an exercise is done. Over the list or the routine, which stay as they were. */
export function ExercisePreview({
  exercise,
  linked = false,
  onClose,
}: {
  exercise: ExerciseOption | null;
  /** Leads to its page. Not from where leaving would lose what was chosen. */
  linked?: boolean;
  onClose: () => void;
}) {
  // Keeps showing it while the sheet leaves.
  const [shown, setShown] = useState(exercise);
  if (exercise && exercise !== shown) setShown(exercise);
  if (!shown) return null;

  return (
    <Sheet animated stacked open={exercise !== null} onClose={onClose} title={shown.name}>
      {/* The arrow keys need something to scroll it. */}
      <div role="group" aria-label="Cómo se hace" tabIndex={0} className="flex flex-col gap-4">
        <Drawings key={shown.id} exercise={shown} />
        <Facts exercise={shown} />
        {linked ? (
          <Link
            href={exerciseHref(shown.id)}
            className="hub-press flex min-h-11 items-center self-start rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand"
          >
            Ver ficha y progreso
          </Link>
        ) : null}
        {shown.drawing ? (
          <Guide exerciseId={shown.id} />
        ) : (
          <p className="text-sm text-text-muted">Aún no tiene dibujo ni instrucciones.</p>
        )}
      </div>
    </Sheet>
  );
}

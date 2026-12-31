"use client";

import { useState } from "react";

import { LoadError } from "@/components/ui/LoadError";
import { Sheet } from "@/components/ui/Sheet";
import { EQUIPMENT_LABEL, MUSCLE_LABEL, type ExerciseOption, type Muscle } from "@/lib/gym/exercises";
import { poses } from "@/lib/gym/pictures";

import { ExerciseThumb } from "./ExerciseThumb";
import { useExerciseGuide } from "./useGym";

const muscleNames = (muscles: Muscle[]) => muscles.map((muscle) => MUSCLE_LABEL[muscle]).join(", ");

function Drawings({ exercise }: { exercise: ExerciseOption }) {
  const drawings = poses(exercise);
  if (!drawings.length) {
    return <ExerciseThumb exercise={exercise} className="h-40 w-40 self-center" />;
  }
  return (
    <div className={drawings.length === 2 ? "grid grid-cols-2 gap-2" : "mx-auto w-full max-w-xs"}>
      {drawings.map(({ label, alt, src }) => (
        <figure key={src} className="flex min-w-0 flex-col gap-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={alt}
            width={512}
            height={512}
            draggable={false}
            className="aspect-square w-full rounded-xl border border-border bg-white object-contain"
          />
          {label ? (
            <figcaption className="text-center text-xs font-medium text-text-muted">{label}</figcaption>
          ) : null}
        </figure>
      ))}
    </div>
  );
}

function Guide({ exerciseKey }: { exerciseKey: string }) {
  const guide = useExerciseGuide(exerciseKey);
  if (!guide.data) {
    return guide.isLoading && guide.isFetching ? (
      <div
        role="status"
        aria-label="Cargando"
        className="min-h-48 animate-pulse rounded-xl bg-surface-sunken"
      />
    ) : (
      <LoadError onRetry={() => void guide.refetch()} />
    );
  }
  return (
    <>
      <section className="flex flex-col gap-2">
        <h3 className="text-base font-semibold">Instrucciones</h3>
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm marker:font-semibold marker:text-brand">
          {guide.data.instructions.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>
      {guide.data.tips.length ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-base font-semibold">Consejos</h3>
          <ul className="flex list-disc flex-col gap-2 pl-5 text-sm marker:text-brand">
            {guide.data.tips.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/** How an exercise is done. Over the list or the routine, which stay as they were. */
export function ExercisePreview({
  exercise,
  onClose,
}: {
  exercise: ExerciseOption | null;
  onClose: () => void;
}) {
  // Keeps showing it while the sheet leaves.
  const [shown, setShown] = useState(exercise);
  if (exercise && exercise !== shown) setShown(exercise);
  if (!shown) return null;

  const helpers = shown.secondaryMuscles.filter((muscle) => !shown.muscles.includes(muscle));
  const facts = [
    ["Músculo principal", muscleNames(shown.muscles)],
    ["También trabaja", muscleNames(helpers)],
    ["Equipo", EQUIPMENT_LABEL[shown.equipment]],
  ].filter(([, value]) => value);

  return (
    <Sheet animated stacked open={exercise !== null} onClose={onClose} title={shown.name}>
      {/* It holds nothing to focus, and the arrow keys need something to scroll it. */}
      <div role="group" aria-label="Cómo se hace" tabIndex={0} className="flex flex-col gap-4">
        <Drawings key={shown.id} exercise={shown} />
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {facts.map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-text-muted">{name}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        {shown.drawing && shown.exerciseKey ? (
          <Guide exerciseKey={shown.exerciseKey} />
        ) : (
          <p className="text-sm text-text-muted">Aún no tiene dibujo ni instrucciones.</p>
        )}
      </div>
    </Sheet>
  );
}

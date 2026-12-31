"use client";

import { LoadError } from "@/components/ui/LoadError";
import { EQUIPMENT_LABEL, MUSCLE_LABEL, type ExerciseOption, type Muscle } from "@/lib/gym/exercises";
import { poses } from "@/lib/gym/pictures";
import type { ExerciseCard } from "@/lib/gym/progress";

import { ExerciseThumb } from "./ExerciseThumb";
import { useExerciseCard } from "./useGym";

const muscleNames = (muscles: Muscle[]) => muscles.map((muscle) => MUSCLE_LABEL[muscle]).join(", ");

export function Drawings({ exercise }: { exercise: ExerciseOption }) {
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

/** What it trains, and with what. */
export function Facts({ exercise }: { exercise: ExerciseOption }) {
  const helpers = exercise.secondaryMuscles.filter((muscle) => !exercise.muscles.includes(muscle));
  const facts = [
    ["Músculo principal", muscleNames(exercise.muscles)],
    ["También trabaja", muscleNames(helpers)],
    ["Equipo", EQUIPMENT_LABEL[exercise.equipment]],
  ].filter(([, value]) => value);
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {facts.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-text-muted">{name}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Steps({ card }: { card: ExerciseCard }) {
  return (
    <>
      {card.instructions.length ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-base font-semibold">Instrucciones</h3>
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm marker:font-semibold marker:text-brand">
            {card.instructions.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>
      ) : null}
      {card.tips.length ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-base font-semibold">Consejos</h3>
          <ul className="flex list-disc flex-col gap-2 pl-5 text-sm marker:text-brand">
            {card.tips.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/** Its steps and tips. One without them shows nothing. */
export function Guide({ exerciseId }: { exerciseId: string }) {
  const card = useExerciseCard(exerciseId);
  if (card.data) return <Steps card={card.data} />;
  return card.isLoading && card.isFetching ? (
    <div
      role="status"
      aria-label="Cargando"
      className="min-h-48 animate-pulse rounded-xl bg-surface-sunken"
    />
  ) : (
    <LoadError onRetry={() => void card.refetch()} />
  );
}

"use client";

import { useState } from "react";

import { IconDumbbell } from "@/components/ui/Icons";
import type { ExerciseOption } from "@/lib/gym/exercises";
import { thumbnails } from "@/lib/gym/pictures";

/** Its drawing; without one, the muscle it trains; without that, an icon. */
export function ExerciseThumb({
  exercise,
  className = "h-11 w-11",
}: {
  exercise: ExerciseOption;
  className?: string;
}) {
  const [failed, setFailed] = useState(0);
  const src = thumbnails(exercise)[failed];
  return (
    <span
      className={`flex flex-none items-center justify-center overflow-hidden rounded-full border border-border bg-white text-neutral-500 ${className}`}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={src}
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailed(failed + 1)}
          className="pointer-events-none h-full w-full object-cover"
        />
      ) : (
        <IconDumbbell className="h-1/2 w-1/2" />
      )}
    </span>
  );
}

/** The thumbnail that opens the preview. */
export function ThumbButton({
  exercise,
  onPreview,
  className = "",
}: {
  exercise: ExerciseOption;
  onPreview: (exercise: ExerciseOption) => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={`Ver cómo se hace ${exercise.name}`}
      onClick={() => onPreview(exercise)}
      className={`hub-press hub-hold flex-none rounded-full ${className}`}
    >
      <ExerciseThumb exercise={exercise} />
    </button>
  );
}

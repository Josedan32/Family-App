"use client";

import type { ExerciseOption } from "@/lib/gym/exercises";
import { useLongPress } from "@/lib/longPress";

import { ExerciseLabel } from "./ExerciseBrowser";
import { ThumbButton } from "./ExerciseThumb";

/** One of the list. Holding it, or touching its thumbnail, shows how it is done. */
export function ExerciseRow({
  exercise,
  onClick,
  onPreview,
  pressed,
  icon,
}: {
  exercise: ExerciseOption;
  onClick: () => void;
  onPreview: (exercise: ExerciseOption) => void;
  /** Only where rows are chosen. */
  pressed?: boolean;
  icon?: React.ReactNode;
}) {
  const hold = useLongPress(() => onPreview(exercise));
  return (
    <div
      {...hold}
      className={`hub-hold flex min-h-[56px] rounded-xl pl-2 ${pressed ? "bg-brand-tint" : "hub-row"}`}
    >
      <button
        type="button"
        aria-pressed={pressed}
        onClick={onClick}
        className="hub-press order-2 flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2 py-1 text-left"
      >
        <ExerciseLabel exercise={exercise} />
        {icon}
      </button>
      {/* After the main action for the keyboard, before it on screen. */}
      <ThumbButton exercise={exercise} onPreview={onPreview} className="order-1 self-center" />
    </div>
  );
}

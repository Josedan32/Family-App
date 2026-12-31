import Link from "next/link";

import type { TrainedSession } from "@/lib/gym/session";

import { sessionHref } from "./useTraining";

const PILL =
  "hub-press flex min-h-11 flex-none items-center rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand disabled:opacity-50";
const WIDE =
  "hub-press flex min-h-[52px] w-full items-center justify-center rounded-xl bg-brand px-6 font-medium text-brand-contrast disabled:opacity-50";

/** Begins a routine. With a training open, goes on with that one instead. */
export function StartButton({
  open,
  routineName,
  wide = false,
  disabled,
  onStart,
}: {
  open: TrainedSession | null;
  /** Where there are several, to tell them apart by ear. */
  routineName?: string;
  wide?: boolean;
  disabled: boolean;
  onStart: () => void;
}) {
  const className = wide ? WIDE : PILL;
  return open ? (
    <Link
      href={sessionHref(open.id)}
      aria-label={routineName && `Continuar ${open.name}`}
      className={className}
    >
      Continuar
    </Link>
  ) : (
    <button
      type="button"
      aria-label={routineName && `Empezar ${routineName}`}
      disabled={disabled}
      onClick={onStart}
      className={className}
    >
      Empezar
    </button>
  );
}

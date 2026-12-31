"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { EmptyState } from "@/components/ui/EmptyState";
import { IconDumbbell } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { emptyDraft, toDraft } from "@/lib/gym/routineDraft";

import { Loading } from "./Loading";
import { RoutineEditor } from "./RoutineEditor";
import { useGymSettings, useRoutines } from "./useGym";

function askedDay(text: string | null): number | null {
  return text !== null && /^[0-6]$/.test(text) ? Number(text) : null;
}

/** A routine by its id. A new one has an id before it exists, so saving twice is saving once. */
export function RoutinePage({ id }: { id: string }) {
  const params = useSearchParams();
  const routines = useRoutines();
  const settings = useGymSettings();

  if (!routines.data || !settings.data) {
    const waiting = [routines, settings].some((q) => q.isLoading && q.isFetching);
    return waiting && !routines.isError && !settings.isError ? (
      <Loading />
    ) : (
      <LoadError
        onRetry={() => {
          void routines.refetch();
          void settings.refetch();
        }}
      />
    );
  }

  const unit = settings.data.weight_unit;
  const routine = routines.data.find((one) => one.id === id);
  const isNew = params.get("nueva") === "1";
  if (!routine && !isNew) {
    return (
      <EmptyState
        icon={<IconDumbbell />}
        message="Esta rutina no existe."
        action={
          <Link
            href="/personal/gym"
            className="hub-press flex min-h-11 items-center rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand"
          >
            Ir a Gym
          </Link>
        }
      />
    );
  }
  return (
    <RoutineEditor
      key={`${id}-${unit}`}
      id={id}
      routine={routine}
      initial={routine ? toDraft(routine, unit) : emptyDraft(askedDay(params.get("dia")))}
      others={routines.data.filter((one) => one.id !== id)}
      unit={unit}
    />
  );
}

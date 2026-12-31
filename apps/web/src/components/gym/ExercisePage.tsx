"use client";

import Link from "next/link";
import { useState } from "react";

import { Panel } from "@/components/personalFinance/Panel";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconChevronRight, IconDumbbell } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { Segmented } from "@/components/ui/Segmented";
import { ApiError } from "@/lib/api/errors";
import { formatDayMonthYear, weekdayDayMonth } from "@/lib/dates";
import {
  bestLabel, bestText, cardOption, chartOf, type ChartView, type ExerciseProgress,
} from "@/lib/gym/progress";
import { setsText } from "@/lib/gym/session";
import { formatWeight, type WeightUnit } from "@/lib/gym/weight";

import { Drawings, Facts, Guide } from "./ExerciseDetails";
import { Growing } from "./Growing";
import { Loading } from "./Loading";
import { ProgressChart } from "./ProgressChart";
import { useExerciseCard, useExerciseProgress, useWeightUnit } from "./useGym";
import { sessionHref } from "./useTraining";

const VIEWS = [
  { value: "one_rep_max", label: "1RM estimado" },
  { value: "best", label: "Peso" },
] as const;

const FIGURE: Record<ExerciseProgress["measured_by"], string> = {
  weight: "Peso", reps: "Reps", seconds: "Segundos",
};

function Chart({ progress, unit }: { progress: ExerciseProgress; unit: WeightUnit }) {
  const { measured_by, sessions } = progress;
  const estimates = measured_by === "weight" ? chartOf(progress, "one_rep_max") : [];
  const [chosen, setChosen] = useState<ChartView | null>(null);
  const view = chosen ?? (estimates.length > 1 ? "one_rep_max" : "best");
  const points = view === "one_rep_max" ? estimates : chartOf(progress, "best");

  if (sessions.length < 2) {
    return (
      <p className="text-sm text-text-muted">
        {sessions.length
          ? "Un entrenamiento más y verás aquí tu progreso."
          : "Entrénalo dos veces y verás aquí tu progreso."}
      </p>
    );
  }
  return (
    <>
      {measured_by === "weight" ? (
        <Segmented label="Qué mostrar" options={VIEWS} value={view} onChange={setChosen} />
      ) : null}
      {points.length > 1 ? (
        <ProgressChart
          key={view}
          label={view === "one_rep_max" ? "1RM estimado" : FIGURE[measured_by]}
          points={points}
          format={(value) =>
            measured_by === "weight"
              ? formatWeight(value, unit)
              : `${value} ${measured_by === "reps" ? "reps" : "seg"}`
          }
        />
      ) : (
        <p className="text-sm text-text-muted">
          Se calcula con series de 1 a 12 reps. Aún no hay dos entrenamientos así.
        </p>
      )}
    </>
  );
}

function ProgressPanels({ exerciseId }: { exerciseId: string }) {
  const progress = useExerciseProgress(exerciseId);
  const unit = useWeightUnit();
  const { data } = progress;
  return (
    <>
      <Panel
        title="Tu progreso"
        loading={!data}
        error={!data && (progress.isError || progress.isPaused)}
        onRetry={() => void progress.refetch()}
        minHeight={data ? undefined : "12rem"}
      >
        {data ? <Chart progress={data} unit={unit} /> : null}
      </Panel>
      {data?.records.length ? (
        <Panel title="Récords">
          <Growing items={data.records}>
            {(record) => (
              <li
                key={`${record.kind}-${record.weight_g}`}
                className="flex items-center justify-between gap-3 py-2"
              >
                <span className="min-w-0 text-sm">
                  <span className="block font-medium">{bestLabel(record)}</span>
                  <span className="block text-xs text-text-muted">
                    {formatDayMonthYear(record.performed_on)}
                  </span>
                </span>
                <span className="tabular flex-none font-bold text-brand">{bestText(record, unit)}</span>
              </li>
            )}
          </Growing>
        </Panel>
      ) : null}
      {data?.sessions.length ? (
        <Panel title="Últimas series" note={data.measured_by === "weight" ? `Peso en ${unit}` : undefined}>
          <Growing items={[...data.sessions].reverse()}>
            {(one) => (
              <li key={one.session_id}>
                <Link
                  href={sessionHref(one.session_id)}
                  className="hub-row hub-press flex min-h-[52px] items-center gap-3 rounded-xl py-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-text-muted">{weekdayDayMonth(one.performed_on)}</span>
                    <span className="tabular block text-sm font-medium">{setsText(one.sets, unit)}</span>
                  </span>
                  <IconChevronRight className="flex-none text-text-muted" />
                </Link>
              </li>
            )}
          </Growing>
        </Panel>
      ) : null}
    </>
  );
}

/** Everything about one exercise: how it is done, and how it is going. */
export function ExercisePage({ exerciseRef }: { exerciseRef: string }) {
  const card = useExerciseCard(exerciseRef);

  if (!card.data) {
    if (card.error instanceof ApiError && card.error.status === 404) {
      return (
        <EmptyState
          icon={<IconDumbbell />}
          message="Este ejercicio no existe."
          action={
            <Link
              href="/personal/gym/ejercicios"
              className="hub-press flex min-h-11 items-center rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand"
            >
              Ver ejercicios
            </Link>
          }
        />
      );
    }
    return card.isLoading && card.isFetching ? (
      <Loading />
    ) : (
      <LoadError onRetry={() => void card.refetch()} />
    );
  }
  const exercise = cardOption(card.data);
  return (
    <>
      <h1 className="break-words text-[1.75rem] font-bold leading-9 tracking-tight">{exercise.name}</h1>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <Panel title="Cómo se hace">
          <Drawings exercise={exercise} />
          <Facts exercise={exercise} />
          <Guide exerciseId={exerciseRef} />
        </Panel>
        <div className="flex min-w-0 flex-col gap-4">
          <ProgressPanels exerciseId={exerciseRef} />
        </div>
      </div>
    </>
  );
}

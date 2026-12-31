"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Panel } from "@/components/personalFinance/Panel";
import { IconChevronRight } from "@/components/ui/Icons";
import { barHeights } from "@/lib/chartGeometry";
import { formatDayMonth, weekdayDayMonth } from "@/lib/dates";
import { MUSCLE_LABEL } from "@/lib/gym/exercises";
import {
  everyMuscle, exerciseHref, muscleHref, setsLabel, setsLevel, weekLabel, type Progress,
} from "@/lib/gym/progress";

import { BestList } from "./BestList";
import { BodyMap, LevelLegend, LevelSwatch } from "./BodyMap";
import { Growing } from "./Growing";
import { useProgress, useWeightUnit } from "./useGym";

type Week = Progress["weeks"][number];

const WEEKS = 12;
const PLOT_HEIGHT = 96;
const STEP =
  "hub-press flex h-11 w-11 items-center justify-center rounded-full text-text-muted disabled:opacity-30";

const trainings = (count: number) => (count === 1 ? "1 entrenamiento" : `${count} entrenamientos`);

function WeekBars({
  weeks, selected, onSelect,
}: {
  weeks: Week[];
  selected: Week;
  onSelect: (week: Week) => void;
}) {
  const heights = barHeights(weeks.map((week) => week.sessions), PLOT_HEIGHT);
  const at = weeks.indexOf(selected);
  const [before, after] = [weeks[at - 1], weeks[at + 1]];
  const month = (week: Week) => formatDayMonth(week.starts_on).split(" ")[1];
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <div data-testid="week-figure" aria-live="polite" className="min-w-0 text-sm">
          <p className="text-text-muted">{weekLabel(selected.starts_on)}</p>
          <p className="tabular text-[1.375rem] font-bold leading-7">{trainings(selected.sessions)}</p>
        </div>
        {/* A bar is narrow for a finger on a phone. */}
        <div className="flex flex-none">
          <button type="button" aria-label="Semana anterior" disabled={!before} onClick={() => before && onSelect(before)} className={STEP}>
            <IconChevronRight className="rotate-180" />
          </button>
          <button type="button" aria-label="Semana siguiente" disabled={!after} onClick={() => after && onSelect(after)} className={STEP}>
            <IconChevronRight />
          </button>
        </div>
      </div>
      <div className="flex">
        {weeks.map((week, index) => {
          const active = week === selected;
          const starts = index === 0 || month(week) !== month(weeks[index - 1]);
          return (
            <button
              key={week.starts_on}
              type="button"
              aria-pressed={active}
              aria-label={`${weekLabel(week.starts_on)}: ${trainings(week.sessions)}`}
              onClick={() => onSelect(week)}
              className={`flex flex-1 flex-col items-center gap-1 rounded-lg py-2 !min-w-0 ${
                active ? "bg-surface-sunken" : "hub-row"
              }`}
            >
              <span className="flex w-full items-end justify-center" style={{ height: PLOT_HEIGHT }}>
                <span
                  className={`w-3.5 rounded-t sm:w-6 ${
                    week.sessions ? "bg-brand" : "bg-[var(--chart-neutral)]"
                  } ${active || !week.sessions ? "" : "opacity-55"}`}
                  style={{ height: week.sessions ? heights[index] : 2 }}
                />
              </span>
              <span className={`h-4 text-xs ${active ? "font-semibold text-text" : "text-text-muted"}`}>
                {starts ? month(week) : ""}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function WeekMuscles({ week }: { week: Week }) {
  const router = useRouter();
  const muscles = everyMuscle(week.muscles);
  const setsOf = new Map(muscles.map(({ muscle, sets }) => [muscle, sets]));
  const trained = muscles.filter(({ sets }) => sets);
  const rest = muscles.filter(({ sets }) => !sets);
  const most = Math.max(...trained.map(({ sets }) => sets), 1);
  return (
    <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2">
      <div className="flex flex-col gap-4">
        <BodyMap
          level={(muscle) => setsLevel(setsOf.get(muscle) ?? 0)}
          describe={(muscle) => `${MUSCLE_LABEL[muscle]}: ${setsLabel(setsOf.get(muscle) ?? 0)}`}
          onPick={(muscle) => router.push(muscleHref(muscle))}
        />
        <LevelLegend />
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        {trained.length ? (
          <ul aria-label="Músculos" className="flex flex-col gap-1">
            {trained.map(({ muscle, sets }) => (
              <li key={muscle}>
                <Link
                  href={muscleHref(muscle)}
                  className="hub-row hub-press flex min-h-[52px] flex-col justify-center gap-1 rounded-xl px-2 text-sm"
                >
                  <span className="flex items-center gap-3">
                    <LevelSwatch level={setsLevel(sets)} />
                    <span className="min-w-0 flex-1 font-medium">{MUSCLE_LABEL[muscle]}</span>
                    <span className="tabular flex-none font-semibold">{setsLabel(sets)}</span>
                  </span>
                  <span aria-hidden="true" className="h-1.5 rounded-full bg-surface-sunken">
                    <span className="block h-full rounded-full bg-brand" style={{ width: `${(sets / most) * 100}%` }} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-text-muted">Aún no hay series esta semana. Toca un músculo para ver sus ejercicios.</p>
        )}
        <details className="group rounded-2xl bg-surface-sunken px-3">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
            <span>
              Sin trabajar <span className="tabular font-normal text-text-muted">· {rest.length}</span>
            </span>
            <IconChevronRight aria-hidden="true" className="text-text-muted transition-transform duration-200 ease-out group-open:rotate-90" />
          </summary>
          <ul aria-label="Sin trabajar" className="grid grid-cols-2 gap-x-2 pb-2">
            {rest.map(({ muscle }) => (
              <li key={muscle}>
                <Link
                  href={muscleHref(muscle)}
                  className="hub-press flex min-h-11 items-center text-sm text-text-muted md:min-h-9"
                >
                  {MUSCLE_LABEL[muscle]}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </div>
  );
}

function Summary({ week, records }: { week: Week; records: number }) {
  const trained = week.muscles.filter(({ sets }) => sets);
  const figures = [
    ["Entrenos", week.sessions],
    ["Series", trained.reduce((all, { sets }) => all + sets, 0).toLocaleString("es-CO")],
    ["Músculos", `${trained.length} de ${everyMuscle([]).length}`],
    ["Récords", records],
  ] as const;
  return (
    <section aria-label="Resumen de la semana" className="lg:col-span-2">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {figures.map(([label, value]) => (
          <div key={label} className="hub-card flex min-w-0 flex-col-reverse gap-1 p-4">
            <dt className="text-xs text-text-muted">{label}</dt>
            <dd className="tabular text-[1.75rem] font-bold leading-8">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Records({ records }: { records: Progress["records"] }) {
  const unit = useWeightUnit();
  if (!records.length) {
    return (
      <p className="text-sm text-text-muted">
        Aún no hay récords en estas semanas. La primera vez de un ejercicio no cuenta: es la que hay que superar.
      </p>
    );
  }
  return (
    <Growing items={records}>
      {(record) => {
        const id = record.exercise_key ?? record.custom_exercise_id ?? "";
        return (
          <li key={`${record.session_id}-${id}`} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
            <Link href={exerciseHref(id)} className="flex min-h-11 items-center break-words font-medium">
              {record.name}
            </Link>
            <BestList bests={record.bests} unit={unit} />
            <p className="text-xs text-text-muted">{weekdayDayMonth(record.performed_on)}</p>
          </li>
        );
      }}
    </Growing>
  );
}

/** The last weeks: how much was trained, what, and what was beaten. */
export function GymProgress() {
  const progress = useProgress(WEEKS);
  const [chosen, setChosen] = useState<string | null>(null);
  const weeks = progress.data?.weeks ?? [];
  const selected = weeks.find((week) => week.starts_on === chosen) ?? weeks.at(-1);
  const state = {
    loading: !progress.data,
    error: !progress.data && (progress.isError || progress.isPaused),
    onRetry: () => void progress.refetch(),
  };
  // One failure, said once.
  if (state.error) return <Panel title="Progreso de las últimas semanas" {...state} minHeight="14rem" />;

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      {selected && progress.data ? (
        <Summary week={selected} records={progress.data.records.length} />
      ) : null}
      <div className="flex min-w-0 flex-col gap-4">
        <Panel title="Entrenamientos por semana" {...state} minHeight="15rem">
          {selected ? (
            <WeekBars weeks={weeks} selected={selected} onSelect={(week) => setChosen(week.starts_on)} />
          ) : null}
        </Panel>
        <Panel
          title="Series por músculo"
          note={selected && weekLabel(selected.starts_on)}
          {...state}
          minHeight="24rem"
        >
          {selected ? <WeekMuscles week={selected} /> : null}
        </Panel>
      </div>
      <Panel title="Récords" {...state} minHeight="10rem">
        {progress.data ? <Records records={progress.data.records} /> : null}
      </Panel>
    </div>
  );
}

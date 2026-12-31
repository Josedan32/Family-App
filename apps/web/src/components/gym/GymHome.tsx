"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { Panel } from "@/components/personalFinance/Panel";
import { AddButton } from "@/components/ui/AddButton";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconArrowUp, IconChartLineUp, IconClock, IconDumbbell } from "@/components/ui/Icons";
import { Segmented } from "@/components/ui/Segmented";
import { weekdayIndex } from "@/lib/dates";
import { WEIGHT_UNITS } from "@/lib/gym/weight";

import { ExercisePreviews } from "./ExercisePreviews";
import { useGymSettings, useRoutines, useSaveWeightUnit } from "./useGym";
import { newId } from "@/lib/newId";
import { useTraining } from "./useTraining";
import { OpenSessionPanel, RoutineRow, TodayPanel, WeekPanel, routineHref } from "./HomePanels";
import { PILL } from "./styles";


const SECTIONS = [
  { href: "/personal/gym/progreso", label: "Progreso", Icon: IconChartLineUp },
  { href: "/personal/gym/historial", label: "Historial", Icon: IconClock },
  { href: "/personal/gym/ejercicios", label: "Ejercicios", Icon: IconDumbbell },
  { href: "/personal/gym/importar", label: "Importar", Icon: IconArrowUp },
];

function newRoutineHref(day: number | null): string {
  // It gets its id here, so a save that is repeated does not make another one.
  return `${routineHref(newId())}?nueva=1${day === null ? "" : `&dia=${day}`}`;
}

function Home({ today }: { today: string }) {
  const router = useRouter();
  const routines = useRoutines();
  const settings = useGymSettings();
  const saveUnit = useSaveWeightUnit();
  const day = weekdayIndex(today);
  const unit = settings.data?.weight_unit;
  const training = useTraining();
  const create = (on: number | null) => router.push(newRoutineHref(on));

  const ready = routines.data && unit;
  const failed = !ready && [routines, settings].some((q) => q.isError || q.isPaused);
  const loose = routines.data?.filter((routine) => routine.weekday === null) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[1.75rem] font-bold leading-9 tracking-tight">Gym</h1>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {training.open ? null : (
            <button type="button" onClick={training.beginFree} className={PILL}>
              Entrenamiento libre
            </button>
          )}
          {/* With no routines, the card below offers it. */}
          {routines.data?.length ? (
            <AddButton tour="gym.create" onClick={() => create(null)}>Crear rutina</AddButton>
          ) : null}
          <div className="w-28 flex-none">
            <Segmented
              label="Unidad de peso"
              options={WEIGHT_UNITS}
              value={unit ?? null}
              onChange={(value) => saveUnit.mutate(value)}
            />
          </div>
        </div>
      </div>
      <nav
        aria-label="Secciones de Gym"
        data-tour="gym.sections"
        className="hub-card grid grid-cols-4 gap-1 p-1 md:w-fit"
      >
        {SECTIONS.map(({ href, label, Icon }) => (
          <Link
            key={href}
            href={href}
            className="hub-row hub-press flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1 text-xs font-semibold md:min-h-11 md:flex-row md:gap-2 md:px-4 md:text-sm"
          >
            <Icon aria-hidden="true" className="flex-none text-[1.375rem] text-brand" />
            <span className="max-w-full truncate">{label}</span>
          </Link>
        ))}
      </nav>

      {training.open ? <OpenSessionPanel session={training.open} /> : null}

      {!ready ? (
        <Panel
          title="Tus rutinas"
          minHeight="24rem"
          loading={!failed}
          error={failed}
          onRetry={() => {
            void routines.refetch();
            void settings.refetch();
          }}
        />
      ) : routines.data.length === 0 ? (
        <div className="hub-card p-4">
          <EmptyState
            icon={<IconDumbbell />}
            message="Aún no tienes rutinas."
            action={
              <Button
                type="button"
                data-tour="gym.create"
                onClick={() => create(null)}
                className="hub-press !rounded-xl"
              >
                Crear rutina
              </Button>
            }
          />
        </div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <TodayPanel
            routine={routines.data.find((routine) => routine.weekday === day)}
            day={day}
            unit={unit}
            training={training}
          />
          <div className="flex min-w-0 flex-col gap-4">
            <WeekPanel routines={routines.data} today={day} training={training} onCreate={create} />
            {loose.length ? (
              <Panel title="Sin día">
                <ul className="flex flex-col gap-1">
                  {loose.map((routine) => (
                    <li key={routine.id}>
                      <RoutineRow routine={routine} training={training} />
                    </li>
                  ))}
                </ul>
              </Panel>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

export function GymHome({ today }: { today: string }) {
  return (
    <ExercisePreviews>
      <Home today={today} />
    </ExercisePreviews>
  );
}

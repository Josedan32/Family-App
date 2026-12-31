"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { Panel } from "@/components/personalFinance/Panel";
import { AddButton } from "@/components/ui/AddButton";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconDumbbell, IconPlus } from "@/components/ui/Icons";
import { Segmented } from "@/components/ui/Segmented";
import { weekdayIndex } from "@/lib/dates";
import { lineSummary, toDraft, WEEKDAYS, type Routine } from "@/lib/gym/routineDraft";
import { countSets, type TrainedSession } from "@/lib/gym/session";
import { WEIGHT_UNITS, type WeightUnit } from "@/lib/gym/weight";

import { exerciseCount } from "./ExerciseBrowser";
import { ExercisePreviews, WithDrawing } from "./ExercisePreviews";
import { StartButton } from "./StartButton";
import { useGymSettings, useRoutines, useSaveWeightUnit } from "./useGym";
import { sessionHref, useTraining } from "./useTraining";

const ROW =
  "hub-row hub-press flex min-h-[52px] w-full items-center gap-3 rounded-xl px-2 py-1 text-left";
const PILL =
  "hub-press flex min-h-11 items-center gap-1 rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand";

type Training = ReturnType<typeof useTraining>;
const routineHref = (id: string) => `/personal/gym/rutinas/${id}`;

function newRoutineHref(day: number | null): string {
  // It gets its id here, so a save that is repeated does not make another one.
  return `${routineHref(crypto.randomUUID())}?nueva=1${day === null ? "" : `&dia=${day}`}`;
}

function OpenSessionPanel({ session }: { session: TrainedSession }) {
  const { done, total } = countSets(session);
  return (
    <Panel
      title="En curso"
      action={
        <Link
          href={sessionHref(session.id)}
          className="hub-press flex min-h-[52px] items-center rounded-xl bg-brand px-6 font-medium text-brand-contrast"
        >
          Continuar
        </Link>
      }
    >
      <div>
        <p className="text-[1.375rem] font-bold leading-7">{session.name}</p>
        <p className="tabular text-sm text-text-muted">
          {done} de {total} series
        </p>
      </div>
    </Panel>
  );
}

function TodayPanel({
  routine,
  day,
  unit,
  training,
}: {
  routine?: Routine;
  day: number;
  unit: WeightUnit;
  training: Training;
}) {
  return (
    <Panel
      title={`Hoy, ${WEEKDAYS[day].toLowerCase()}`}
      action={
        routine ? (
          <Link href={routineHref(routine.id)} className={PILL}>
            Abrir rutina
          </Link>
        ) : null
      }
    >
      {routine ? (
        <>
          <p className="text-[1.375rem] font-bold leading-7">{routine.name}</p>
          {routine.notes ? <p className="text-sm text-text-muted">{routine.notes}</p> : null}
          <ol className="flex flex-col divide-y divide-border">
            {toDraft(routine, unit).lines.map((line) => (
              <li key={line.id} className="py-2">
                <WithDrawing exerciseId={line.exerciseKey ?? line.customExerciseId}>
                  <p className="text-sm font-medium">{line.name}</p>
                  <p className="tabular text-xs text-text-muted">{lineSummary(line, unit)}</p>
                </WithDrawing>
              </li>
            ))}
          </ol>
          <StartButton
            wide
            open={training.open}
            disabled={!routine.exercises.length}
            onStart={() => training.begin(routine)}
          />
        </>
      ) : (
        <p className="py-4 text-sm text-text-muted">Hoy no tienes rutina. Buen día para descansar.</p>
      )}
    </Panel>
  );
}

/** The routine to be changed, and next to it the way to train it. */
function RoutineRow({
  routine,
  day,
  training,
}: {
  routine: Routine;
  day?: React.ReactNode;
  training: Training;
}) {
  return (
    <div className="flex items-center gap-2">
      <Link href={routineHref(routine.id)} className={`${ROW} min-w-0 flex-1`}>
        {day}
        <span className="min-w-0 flex-1 break-words">
          <span className="block text-sm font-medium">{routine.name}</span>
          <span className="block text-xs text-text-muted">
            {exerciseCount(routine.exercises.length)}
          </span>
        </span>
      </Link>
      <StartButton
        open={training.open}
        routineName={routine.name}
        disabled={!routine.exercises.length}
        onStart={() => training.begin(routine)}
      />
    </div>
  );
}

function WeekPanel({
  routines,
  today,
  training,
  onCreate,
}: {
  routines: Routine[];
  today: number;
  training: Training;
  onCreate: (day: number) => void;
}) {
  return (
    <Panel title="Tu semana">
      <ol className="flex flex-col gap-1">
        {WEEKDAYS.map((name, index) => {
          const routine = routines.find((one) => one.weekday === index);
          const day = (
            <span
              className={`w-[4.5rem] flex-none text-sm ${
                index === today ? "font-semibold text-brand" : "text-text-muted"
              }`}
            >
              {name}
            </span>
          );
          return (
            <li key={name} aria-current={index === today ? "date" : undefined}>
              {routine ? (
                <RoutineRow routine={routine} day={day} training={training} />
              ) : (
                <button
                  type="button"
                  aria-label={`Crear rutina para el ${name.toLowerCase()}`}
                  onClick={() => onCreate(index)}
                  className={ROW}
                >
                  {day}
                  <span className="flex-1 text-sm text-text-muted">Descanso</span>
                  <IconPlus className="flex-none text-text-muted" />
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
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
        <div className="w-28">
          <Segmented
            label="Unidad de peso"
            options={WEIGHT_UNITS}
            value={unit ?? null}
            onChange={(value) => saveUnit.mutate(value)}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {/* With no routines, the card below offers it. */}
        {routines.data?.length ? (
          <AddButton onClick={() => create(null)}>Crear rutina</AddButton>
        ) : null}
        {training.open ? null : (
          <button
            type="button"
            onClick={training.beginFree}
            className={PILL}
          >
            Entrenamiento libre
          </button>
        )}
        <Link href="/personal/gym/progreso" className={PILL}>
          Progreso
        </Link>
        <Link href="/personal/gym/historial" className={PILL}>
          Historial
        </Link>
        <Link href="/personal/gym/importar" className={PILL}>
          Importar
        </Link>
        <Link href="/personal/gym/ejercicios" className={PILL}>
          Ejercicios
        </Link>
      </div>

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
              <Button type="button" onClick={() => create(null)} className="hub-press !rounded-xl">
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

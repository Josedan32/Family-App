"use client";

import Link from "next/link";
import { Panel } from "@/components/personalFinance/Panel";
import { IconPlus } from "@/components/ui/Icons";
import { lineSummary, toDraft, WEEKDAYS, type Routine } from "@/lib/gym/routineDraft";
import { countSets, type TrainedSession } from "@/lib/gym/session";
import { type WeightUnit } from "@/lib/gym/weight";
import { exerciseCount } from "./ExerciseBrowser";
import { WithDrawing } from "./ExercisePreviews";
import { StartButton } from "./StartButton";
import { sessionHref, useTraining } from "./useTraining";
import { PILL } from "./styles";

const ROW =
  "hub-row hub-press flex min-h-[52px] w-full items-center gap-3 rounded-xl px-2 py-1 text-left";

type Training = ReturnType<typeof useTraining>;
export const routineHref = (id: string) => `/personal/gym/rutinas/${id}`;

export function OpenSessionPanel({ session }: { session: TrainedSession }) {
  const { done, total } = countSets(session);
  return (
    <Panel title="En curso">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="break-words text-[1.375rem] font-bold leading-7">{session.name}</p>
          <p className="tabular text-sm text-text-muted">
            {done} de {total} series
          </p>
        </div>
        <Link
          href={sessionHref(session.id)}
          className="hub-press flex min-h-[52px] flex-none items-center rounded-xl bg-brand px-6 font-medium text-brand-contrast"
        >
          Continuar
        </Link>
      </div>
      <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-surface-sunken">
        <span
          className="block h-full origin-left rounded-full bg-brand transition-transform duration-300 ease-out"
          style={{ transform: `scaleX(${total ? done / total : 0})` }}
        />
      </span>
    </Panel>
  );
}

function Exercises({ routine, unit }: { routine: Routine; unit: WeightUnit }) {
  return (
    <ol className="flex flex-col divide-y divide-border xl:grid xl:grid-cols-2 xl:gap-x-6 xl:divide-y-0">
      {toDraft(routine, unit).lines.map((line) => (
        <li key={line.id} className="py-2">
          <WithDrawing exerciseId={line.exerciseKey ?? line.customExerciseId}>
            <p className="text-sm font-medium">{line.name}</p>
            <p className="tabular text-xs text-text-muted">{lineSummary(line, unit)}</p>
          </WithDrawing>
        </li>
      ))}
    </ol>
  );
}

/** The routine of the closest day after this one, going around the week. */
function nextRoutine(routines: Routine[], day: number): Routine | undefined {
  for (let ahead = 1; ahead < WEEKDAYS.length; ahead += 1) {
    const found = routines.find(({ weekday }) => weekday === (day + ahead) % WEEKDAYS.length);
    if (found) return found;
  }
}

export function TodayPanel({
  routines,
  day,
  unit,
  training,
}: {
  routines: Routine[];
  day: number;
  unit: WeightUnit;
  training: Training;
}) {
  const routine = routines.find(({ weekday }) => weekday === day);
  const next = routine ? undefined : nextRoutine(routines, day);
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
          <Exercises routine={routine} unit={unit} />
          <StartButton
            wide
            open={training.open}
            disabled={!routine.exercises.length}
            onStart={() => training.begin(routine)}
          />
        </>
      ) : (
        <>
          <p className="text-sm text-text-muted">Hoy no tienes rutina. Buen día para descansar.</p>
          {next ? (
            <div className="hidden flex-col gap-2 border-t border-border pt-4 lg:flex">
              <h3 className="text-sm font-semibold">
                Sigue el {WEEKDAYS[next.weekday!].toLowerCase()}: {next.name}
              </h3>
              <Exercises routine={next} unit={unit} />
            </div>
          ) : null}
        </>
      )}
    </Panel>
  );
}

/** The routine to be changed, and next to it the way to train it. */
export function RoutineRow({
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

export function WeekPanel({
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

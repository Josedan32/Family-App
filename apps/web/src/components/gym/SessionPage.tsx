"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/Button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { IconPlus } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { Sheet } from "@/components/ui/Sheet";
import { ApiError } from "@/lib/api/errors";
import {
  addLines, addSet, countSets, editLine, editSet, minutesBetween, removeLine,
  removeSet, resumeLine, sameExercise, skipLine, swapLine,
  type ApiSession, type Exercise, type TrainedLine, type TrainedSession, type TrainedSet,
} from "@/lib/gym/session";
import { DEFAULT_REST, run, stop } from "@/lib/gym/rest";
import {
  adopt, edit, editRest, isPending, readEntry, useGymStore, type Entry,
} from "@/lib/gym/sessionStore";
import { fetchSession, refresh, removeSession } from "@/lib/gym/sessionSync";
import { pushToast } from "@/lib/toast";

import { ExercisePicker } from "./ExercisePicker";
import { ExercisePreviews } from "./ExercisePreviews";
import { useGymUser } from "./gymUser";
import { Loading } from "./Loading";
import { NumberField, wholeNumber } from "./NumberField";
import { RestBar } from "./RestBar";
import { RestSheet } from "./RestSheet";
import { SessionLineCard } from "./SessionLineCard";
import { SessionProblem } from "./SessionProblem";
import { SetSheet } from "./SetSheet";
import { SwapSheet, toExercise } from "./SwapSheet";
import { KEYS, useRoutines, useWeightUnit } from "./useGym";
import { useWakeLock } from "./useWakeLock";
import { NoteField, Finished } from "./SessionFinished";

const GYM_HREF = "/personal/gym";
/** The most the API takes. */
const MAX_LINES = 60;
const MINUTES = wholeNumber(1440);
const RIR = wholeNumber(10);

type Panels =
  | { kind: "set"; lineId: string; setId: string }
  | { kind: "line" | "swap"; lineId: string }
  | { kind: "add" };

function Editor({ entry }: { entry: Entry }) {
  const userId = useGymUser();
  const unit = useWeightUnit();
  const routines = useRoutines();
  const { session } = entry;
  const training = !session.finishedAt;
  // The panel stays known while its sheet slides away.
  const [panel, setPanel] = useState<Panels>({ kind: "add" });
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);

  const change = (step: (now: TrainedSession) => TrainedSession) => edit(userId, session.id, step);
  const show = (next: Panels) => {
    setPanel(next);
    setOpen(true);
    if (next.kind === "add") setRound(round + 1);
  };
  const hide = () => setOpen(false);
  const isOpen = (kind: Panels["kind"]) => open && panel.kind === kind;

  const line = "lineId" in panel ? session.lines.find((one) => one.id === panel.lineId) : undefined;
  const setAt = panel.kind === "set" ? (line?.sets.findIndex((one) => one.id === panel.setId) ?? -1) : -1;
  const set = line?.sets[setAt];

  function changeSet(of: TrainedLine, one: TrainedSet, fields: Partial<TrainedSet>) {
    change((now) => editSet(now, of.id, one.id, fields));
    if (!training || fields.done === undefined) return;
    const { done, total } = countSets(readEntry(userId, session.id)!.session);
    editRest(userId, session.id, (rest, now) => {
      const seconds = of.rest_seconds ?? rest?.seconds ?? DEFAULT_REST;
      return fields.done && done < total && seconds ? run(seconds, now, of.id) : rest && stop(rest);
    });
  }

  /** From any routine. When none has it, the API says it with the next save. */
  const lastTimeOf = (exercise: Exercise) =>
    routines.data?.flatMap((routine) => routine.exercises).find((one) => sameExercise(one, exercise))
      ?.last_time ?? null;

  return (
    <>
      {session.lines.length ? (
        <ol aria-label="Ejercicios" className="flex flex-col gap-3">
          {session.lines.map((one) => (
            <SessionLineCard
              key={one.id}
              line={one}
              unit={unit}
              onSet={(which, fields) => changeSet(one, which, fields)}
              onAddSet={() => change((now) => addSet(now, one.id))}
              onResume={() => change((now) => resumeLine(now, one.id))}
              onOptions={() => show({ kind: "line", lineId: one.id })}
              onSetOptions={(which) => show({ kind: "set", lineId: one.id, setId: which.id })}
            />
          ))}
        </ol>
      ) : (
        <p className="py-8 text-center text-sm text-text-muted">
          Agrega el primer ejercicio para empezar a anotar.
        </p>
      )}
      <button
        type="button"
        disabled={session.lines.length >= MAX_LINES}
        onClick={() => show({ kind: "add" })}
        className="hub-press flex min-h-[52px] items-center justify-center gap-1 rounded-xl bg-brand-tint px-4 text-sm font-semibold text-brand disabled:opacity-50"
      >
        <IconPlus className="text-base" />
        Agregar ejercicios
      </button>
      <NoteField
        label="Notas del entrenamiento"
        value={session.notes}
        onChange={(notes) => change((now) => ({ ...now, notes }))}
      />

      <SetSheet
        open={isOpen("set")}
        onClose={hide}
        position={setAt + 1}
        kind={set?.kind}
        onKind={(kind) => {
          if (line && set) change((now) => editSet(now, line.id, set.id, { kind }));
        }}
        onRemove={
          line && set && line.sets.length > 1
            ? () => {
                hide();
                change((now) => removeSet(now, line.id, set.id));
              }
            : undefined
        }
      >
        {line && set ? (
          <div className="flex items-center justify-between gap-3">
            <span aria-hidden="true" className="text-sm font-medium text-text-muted">
              RIR (opcional)
            </span>
            <NumberField
              label={`RIR de la serie ${setAt + 1}`}
              value={set.rir}
              parse={RIR}
              onChange={(rir) => change((now) => editSet(now, line.id, set.id, { rir }))}
              className="!w-24"
            />
          </div>
        ) : null}
      </SetSheet>

      <Sheet animated open={isOpen("line")} onClose={hide} title={line?.name ?? "Ejercicio"}>
        {line ? (
          <div className="flex flex-col gap-3">
            <NoteField
              label="Nota"
              value={line.note}
              onChange={(note) => change((now) => editLine(now, line.id, { note }))}
            />
            <Button type="button" variant="secondary" onClick={() => show({ kind: "swap", lineId: line.id })}>
              Cambiar por otro
            </Button>
            {!line.skipped && line.sets.some((one) => !one.done) ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  hide();
                  change((now) => skipLine(now, line.id));
                }}
              >
                Saltar
              </Button>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              className="!text-danger"
              onClick={() => {
                hide();
                change((now) => removeLine(now, line.id));
              }}
            >
              Quitar ejercicio
            </Button>
            <p className="text-xs text-text-muted">Solo cambia este entrenamiento, no la rutina.</p>
          </div>
        ) : null}
      </Sheet>

      <SwapSheet
        open={isOpen("swap")}
        exercise={line}
        onClose={hide}
        onPick={(exercise) => {
          hide();
          if (line) change((now) => swapLine(now, line.id, exercise, lastTimeOf(exercise)));
        }}
      />
      <ExercisePicker
        key={round}
        open={isOpen("add")}
        onClose={hide}
        onPick={(options) => {
          hide();
          change((now) =>
            addLines(
              now,
              options
                .slice(0, MAX_LINES - now.lines.length)
                .map(toExercise)
                .map((exercise) => ({ exercise, lastTime: lastTimeOf(exercise) })),
            ),
          );
        }}
      />
    </>
  );
}

/** The one resting for, or the next one with something to do. */
function currentLine({ session, rest }: Entry): TrainedLine | undefined {
  const left = session.lines.filter((line) => !line.skipped && line.sets.some((one) => !one.done));
  return left.find((line) => line.id === rest?.lineId) ?? left[0];
}

function SessionView({ entry, onRemove, removing }: { entry: Entry; onRemove: () => void; removing: boolean }) {
  const userId = useGymUser();
  const { session, problem, rest } = entry;
  const [correcting, setCorrecting] = useState(false);
  const [choosing, setChoosing] = useState({ round: 0, open: false });
  const [putOff, setPutOff] = useState<string | null>(null);
  const training = !session.finishedAt;
  const { done, total } = countSets(session);
  const left = total - done;
  useWakeLock(training);
  const current = currentLine(entry);
  const restSeconds = current?.rest_seconds || rest?.seconds || DEFAULT_REST;

  function chooseRest(seconds: number) {
    setChoosing({ ...choosing, open: false });
    // Of this session only: the routine keeps its own.
    if (current) edit(userId, session.id, (now) => editLine(now, current.id, { rest_seconds: seconds }));
    editRest(userId, session.id, (before, now) => {
      const lineId = current?.id ?? null;
      const counting = before && (before.until !== null || before.left !== null);
      return counting ? run(seconds, now, lineId) : { seconds, until: null, left: null, lineId };
    });
  }

  const change = (fields: Partial<TrainedSession>) =>
    edit(userId, session.id, (now) => ({ ...now, ...fields }));
  function finish() {
    editRest(userId, session.id, () => null);
    // A phone whose clock went back must not end it before it began.
    const end = Math.max(Date.now(), Date.parse(session.startedAt));
    change({ finishedAt: new Date(end).toISOString() });
    window.scrollTo?.(0, 0);
  }

  return (
    <div className={`flex flex-col gap-4 pb-6 ${training || correcting ? "mx-auto w-full max-w-3xl" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="min-w-0 break-words text-[1.75rem] font-bold leading-9 tracking-tight">
          {session.name}
        </h1>
        <div className="flex items-center gap-2">
          <p role="status" className={`text-sm font-medium ${isPending(entry) ? "text-warning" : "text-text-muted"}`}>
            {isPending(entry) ? "Pendiente" : "Guardado"}
          </p>
          {problem && problem !== "rejected" ? (
            <button
              type="button"
              onClick={() => setPutOff(null)}
              className="hub-press min-h-11 rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand"
            >
              Elegir
            </button>
          ) : null}
        </div>
      </div>
      {problem === "rejected" ? (
        <p role="alert" className="text-sm text-danger">
          No se pudo guardar. Quita el último ejercicio que agregaste o revisa los números.
        </p>
      ) : null}

      {training || correcting ? <Editor entry={entry} /> : <Finished entry={entry} />}

      {correcting && session.finishedAt ? (
        <div className="flex items-center justify-between gap-3">
          <span aria-hidden="true" className="text-sm font-medium text-text-muted">
            Duración (min)
          </span>
          <NumberField
            label="Duración (min)"
            value={minutesBetween(session.startedAt, session.finishedAt)}
            parse={(text) => MINUTES(text) ?? undefined}
            onChange={(minutes) =>
              change({
                finishedAt: new Date(Date.parse(session.startedAt) + (minutes ?? 0) * 60_000).toISOString(),
              })
            }
            className="!w-24"
          />
        </div>
      ) : null}

      <div className={`flex flex-col gap-4 ${training || correcting ? "" : "lg:flex-row lg:justify-end"}`}>
        {training ? (
          left ? (
            <ConfirmButton
              primary
              danger={false}
              label="Terminar"
              question={left === 1 ? "Te falta 1 serie. ¿Terminar?" : `Te faltan ${left} series. ¿Terminar?`}
              confirmLabel="Sí, terminar"
              onConfirm={finish}
            />
          ) : (
            <Button type="button" disabled={!done} onClick={finish}>
              Terminar
            </Button>
          )
        ) : (
          <Button type="button" className="lg:min-w-60" variant={correcting ? "primary" : "secondary"} onClick={() => setCorrecting(!correcting)}>
            {correcting ? "Listo" : "Corregir"}
          </Button>
        )}
        <ConfirmButton
          className="lg:min-w-60"
          label="Eliminar entrenamiento"
          pendingLabel="Eliminando…"
          question="¿Eliminar este entrenamiento?"
          confirmLabel="Sí, eliminar"
          pending={removing}
          onConfirm={onRemove}
        />
      </div>

      {training ? (
        <>
          {/* Above the bottom menu on a phone: here the page scrolls, not a panel. */}
          <div data-rest-dock className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] z-[1] md:bottom-4">
            <RestBar
              rest={rest}
              seconds={restSeconds}
              lineId={current?.id ?? null}
              onRest={(step) => editRest(userId, session.id, step)}
              onChoose={() => setChoosing({ round: choosing.round + 1, open: true })}
            />
          </div>
          <RestSheet
            key={choosing.round}
            open={choosing.open}
            seconds={restSeconds}
            onClose={() => setChoosing({ ...choosing, open: false })}
            onChoose={chooseRest}
          />
        </>
      ) : null}
      <SessionProblem
        entry={entry}
        open={problem !== putOff}
        onClose={() => setPutOff(problem)}
      />
    </div>
  );
}

export function SessionPage({ id }: { id: string }) {
  const userId = useGymUser();
  const router = useRouter();
  const client = useQueryClient();
  const ready = useGymStore() !== null;
  const entry = ready ? readEntry(userId, id) : undefined;
  const [failure, setFailure] = useState<"missing" | "error" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [removing, setRemoving] = useState(false);
  const load = ready && !entry && !removing;

  useEffect(() => {
    if (!load) return;
    let here = true;
    fetchSession(id).then(
      (session) => {
        if (here) adopt(userId, session);
      },
      (error) => {
        if (here) setFailure(error instanceof ApiError && error.status === 404 ? "missing" : "error");
      },
    );
    return () => {
      here = false;
    };
  }, [load, userId, id, attempt]);

  useEffect(() => void refresh(userId, id), [userId, id]);

  async function remove() {
    setRemoving(true);
    try {
      await removeSession(userId, id);
      client.setQueryData<ApiSession | null>(KEYS.active, (now) => (now?.id === id ? null : now));
      router.push(GYM_HREF);
    } catch {
      setRemoving(false);
      pushToast({ message: "No se eliminó. Revisa tu conexión e inténtalo de nuevo.", type: "danger" });
    }
  }

  if (entry) {
    return (
      <ExercisePreviews>
        <SessionView entry={entry} removing={removing} onRemove={() => void remove()} />
      </ExercisePreviews>
    );
  }
  if (failure === "missing") {
    return (
      <div className="flex flex-col items-center gap-4 py-12 text-center">
        <p className="text-text-muted">Este entrenamiento no existe.</p>
        <Link
          href={GYM_HREF}
          className="hub-press flex min-h-11 items-center rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand"
        >
          Volver a Gym
        </Link>
      </div>
    );
  }
  if (failure === "error") {
    return (
      <LoadError
        onRetry={() => {
          setFailure(null);
          setAttempt(attempt + 1);
        }}
      />
    );
  }
  return <Loading />;
}

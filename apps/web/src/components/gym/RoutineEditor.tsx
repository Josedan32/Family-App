"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { IconPlus } from "@/components/ui/Icons";
import { Input } from "@/components/ui/Input";
import { Sheet } from "@/components/ui/Sheet";
import { ApiError } from "@/lib/api/errors";
import {
  addExercises,
  addSet,
  checkDraft,
  duplicateLine,
  editLine,
  editSet,
  hasErrors,
  MAX_LINES,
  moveLine,
  removeLine,
  removeSet,
  toRequest,
  WEEKDAYS,
  type Routine,
  type RoutineDraft,
} from "@/lib/gym/routineDraft";
import type { WeightUnit } from "@/lib/gym/weight";
import { useLeaveGuard } from "@/lib/leaveGuard";
import { pushToast } from "@/lib/toast";
import { useUrlPanel } from "@/lib/urlPanel";

import { ExercisePicker } from "./ExercisePicker";
import { ExercisePreviews } from "./ExercisePreviews";
import { RoutineLineCard } from "./RoutineLineCard";
import { SetSheet } from "./SetSheet";
import { SelectField } from "./SelectField";
import { StartButton } from "./StartButton";
import { useDeleteRoutine, useSaveRoutine, whyNotSaved } from "./useGym";
import { useTraining } from "./useTraining";
import { StickyActions } from "@/components/ui/StickyActions";

const GYM_HREF = "/personal/gym";

function without(set: Set<string>, id: string): Set<string> {
  const rest = new Set(set);
  rest.delete(id);
  return rest;
}

export function RoutineEditor({
  id,
  initial,
  routine,
  others,
  unit,
}: {
  id: string;
  /** As it is saved. Missing while it is new. */
  routine: Routine | undefined;
  /** Only its first value counts: what is typed is never replaced by a refetch. */
  initial: RoutineDraft;
  others: Routine[];
  unit: WeightUnit;
}) {
  const router = useRouter();
  const training = useTraining();
  const isNew = !routine;
  const [draft, setDraft] = useState(initial);
  const [saved] = useState(draft);
  const [askingToSave, setAskingToSave] = useState(false);
  const [open, setOpen] = useState(new Set<string>());
  const [attempts, setAttempts] = useState(0);
  // In the address, so going back closes it instead of leaving what is typed.
  const picker = useUrlPanel("ver", "ejercicios");
  const [round, setRound] = useState(0);
  // The set stays known while its sheet slides away.
  const [panel, setPanel] = useState({ open: false, lineId: "", setId: "" });
  const [moved, setMoved] = useState<{ id: string; step: 1 | -1 } | null>(null);
  const root = useRef<HTMLFormElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const save = useSaveRoutine();
  const remove = useDeleteRoutine();

  const errors = attempts ? checkDraft(draft, unit) : { lines: {} };
  const dayTaken = save.error instanceof ApiError && save.error.type === "weekday_taken";
  const failure = dayTaken ? null : (save.error ?? remove.error);
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);
  const guard = useLeaveGuard(changed && !save.isSuccess && !remove.isSuccess);

  useEffect(() => {
    root.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [attempts]);

  // Its row changed places in the page, and the browser drops the focus then.
  useEffect(() => {
    if (!moved) return;
    const button = (step: number) =>
      root.current?.querySelector<HTMLButtonElement>(`[data-move="${moved.id}:${step}"]:enabled`);
    (button(moved.step) ?? button(-moved.step))?.focus();
  }, [moved]);

  const movedTo = moved ? draft.lines.findIndex((line) => line.id === moved.id) : -1;
  const announcement =
    movedTo < 0 ? "" : `${draft.lines[movedTo].name}, puesto ${movedTo + 1} de ${draft.lines.length}`;

  function store(onSaved: (saved: Routine) => void) {
    if (save.isPending) return;
    setAttempts(attempts + 1);
    const found = checkDraft(draft, unit);
    if (hasErrors(found)) {
      setOpen(new Set([...open, ...Object.keys(found.lines)]));
      return;
    }
    remove.reset();
    save.mutate(
      { id, body: toRequest(draft, unit) },
      {
        onSuccess: (now) => {
          pushToast({ message: "Rutina guardada", type: "success" });
          onSaved(now);
        },
      },
    );
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    store(() => router.push(GYM_HREF));
  }

  const panelSets = draft.lines.find((line) => line.id === panel.lineId)?.sets ?? [];
  const panelAt = panelSets.findIndex((set) => set.id === panel.setId);
  const closePanel = () => setPanel({ ...panel, open: false });

  const takenBy = (day: number) => others.find((routine) => routine.weekday === day)?.name;
  const full = draft.lines.length >= MAX_LINES;

  return (
    <ExercisePreviews>
      <form ref={root} onSubmit={submit} noValidate className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[22.5rem_minmax(0,1fr)] lg:grid-rows-[auto_auto_1fr]">
        <div className="flex flex-wrap items-center justify-between gap-3 lg:col-span-2">
          <h1 className="text-[1.75rem] font-bold leading-9 tracking-tight">
            {isNew ? "Nueva rutina" : "Editar rutina"}
          </h1>
          {routine ? (
            <StartButton
              open={training.open}
              disabled={!draft.lines.length || save.isPending || remove.isPending}
              onStart={() => (changed ? setAskingToSave(true) : training.begin(routine))}
            />
          ) : null}
        </div>
        <div className="hub-card grid items-start gap-4 p-4 sm:grid-cols-2 lg:grid-cols-1">
          <Input
            label="Nombre"
            value={draft.name}
            maxLength={80}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            error={errors.name}
          />
          <SelectField
            label="Día"
            value={draft.weekday === null ? "" : String(draft.weekday)}
            onChange={(value) => {
              setDraft({ ...draft, weekday: value === "" ? null : Number(value) });
              if (dayTaken) save.reset();
            }}
            error={dayTaken ? save.error?.message : undefined}
          >
            <option value="">Sin día</option>
            {WEEKDAYS.map((name, day) => {
              const other = takenBy(day);
              return (
                <option key={name} value={day} disabled={other !== undefined}>
                  {other === undefined ? name : `${name} (${other})`}
                </option>
              );
            })}
          </SelectField>
          <div className="sm:col-span-2 lg:col-span-1">
            <Input
              label="Notas (opcional)"
              value={draft.notes}
              maxLength={1000}
              onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
            />
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-2">
          <p role="status" className="sr-only">
            {announcement}
          </p>
          {draft.lines.length ? (
            <ol aria-label="Ejercicios de la rutina" className="flex flex-col gap-2">
              {draft.lines.map((line, index) => (
                <RoutineLineCard
                  key={line.id}
                  line={line}
                  position={index + 1}
                  count={draft.lines.length}
                  unit={unit}
                  open={open.has(line.id)}
                  errors={errors.lines[line.id] ?? {}}
                  onToggle={() =>
                    setOpen(open.has(line.id) ? without(open, line.id) : new Set([...open, line.id]))
                  }
                  onChange={(fields) => setDraft(editLine(draft, line.id, fields))}
                  onSet={(setId, fields) => setDraft(editSet(draft, line.id, setId, fields))}
                  onAddSet={() => setDraft(addSet(draft, line.id))}
                  onSetOptions={(setId) => setPanel({ open: true, lineId: line.id, setId })}
                  onMove={(step) => {
                    setDraft(moveLine(draft, line.id, step));
                    setMoved({ id: line.id, step });
                  }}
                  onDuplicate={() => setDraft(duplicateLine(draft, line.id))}
                  onRemove={() => {
                    setDraft(removeLine(draft, line.id));
                    addButton.current?.focus();
                  }}
                />
              ))}
            </ol>
          ) : (
            <p className="py-4 text-center text-sm text-text-muted">Aún no tiene ejercicios.</p>
          )}
          <button
            ref={addButton}
            type="button"
            disabled={full}
            onClick={() => {
              setRound(round + 1);
              picker.show();
            }}
            className="hub-press flex min-h-[52px] items-center justify-center gap-1 rounded-xl bg-brand-tint px-4 text-sm font-semibold text-brand disabled:opacity-50"
          >
            <IconPlus className="text-base" />
            Agregar ejercicios
          </button>
          {full ? (
            <p className="text-xs text-warning">Una rutina admite hasta {MAX_LINES} ejercicios.</p>
          ) : null}

          {isNew ? null : (
            <ConfirmButton
              className="lg:min-w-60 lg:self-end"
              label="Eliminar rutina"
              question="¿Eliminar esta rutina?"
              confirmLabel="Sí, eliminar"
              pending={remove.isPending}
              onConfirm={() => {
                save.reset();
                remove.mutate(id, { onSuccess: () => router.push(GYM_HREF) });
              }}
            />
          )}
        </div>

        {/* Above the bottom menu on a phone: here the page scrolls, not a panel. */}
        <StickyActions className="flex flex-col gap-2 lg:bottom-auto lg:top-[5.25rem]">
          {failure ? (
            <p role="alert" className="text-sm text-danger">
              {whyNotSaved(failure)}
            </p>
          ) : null}
          <Button type="submit" disabled={save.isPending} className="hub-press !rounded-xl">
            {save.isPending ? "Guardando…" : "Guardar rutina"}
          </Button>
        </StickyActions>
      </form>
      <ExercisePicker
        key={round}
        open={picker.open}
        onClose={picker.hide}
        onPick={(exercises) => {
          setDraft(addExercises(draft, exercises.slice(0, MAX_LINES - draft.lines.length)));
          picker.hide();
        }}
      />
      <SetSheet
        open={panel.open}
        onClose={closePanel}
        position={panelAt + 1}
        kind={panelSets[panelAt]?.kind}
        onKind={(kind) => setDraft(editSet(draft, panel.lineId, panel.setId, { kind }))}
        onRemove={
          panelSets.length > 1
            ? () => {
                closePanel();
                setDraft(removeSet(draft, panel.lineId, panel.setId));
              }
            : undefined
        }
      />
      <Sheet
        open={askingToSave}
        onClose={() => setAskingToSave(false)}
        title="Guarda antes de empezar"
        animated
      >
        <p className="text-sm text-text-muted">
          Cambiaste esta rutina y aún no la has guardado.
        </p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setAskingToSave(false)}>
            Seguir editando
          </Button>
          <Button
            type="button"
            onClick={() => {
              setAskingToSave(false);
              store(training.begin);
            }}
          >
            Guardar y empezar
          </Button>
        </div>
      </Sheet>
      {/* Also over a preview, whose link leaves this page. */}
      <div className="relative z-30">
        <Sheet open={guard.asking} onClose={guard.stay} title="Cambios sin guardar" animated>
          <p className="text-sm text-text-muted">
            Si sales ahora, se pierde lo que cambiaste en esta rutina.
          </p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={guard.stay}>
              Seguir editando
            </Button>
            <Button type="button" variant="danger" onClick={guard.leave}>
              Salir sin guardar
            </Button>
          </div>
        </Sheet>
      </div>
    </ExercisePreviews>
  );
}

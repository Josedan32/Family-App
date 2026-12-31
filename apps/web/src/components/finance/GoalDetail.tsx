"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Input } from "@/components/ui/Input";
import { LoadError } from "@/components/ui/LoadError";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet } from "@/components/ui/Sheet";
import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { AT_ONCE, tellNotSaved, whyNotSaved } from "@/lib/api/notSaved";
import { formatDayMonthYear, todayLocal } from "@/lib/dates";
import { pushToast } from "@/lib/toast";

import { MoneyDisplay } from "./MoneyDisplay";
import type { Goal } from "./GoalCard";
import { GoalForm } from "./GoalForm";

const KINDS = [
  { value: "deposit", label: "Abonar" },
  { value: "withdrawal", label: "Retirar" },
] as const;

interface Entry {
  id: string;
  kind: "deposit" | "withdrawal";
  amount_minor: number;
  occurred_on: string;
  note: string | null;
  currency: string;
}

const ENTRY = {
  deposit: { label: "Abono", question: "¿Eliminar este abono?", deleted: "Abono eliminado" },
  withdrawal: {
    label: "Retiro",
    question: "¿Eliminar este retiro? También se quita de tus ingresos.",
    deleted: "Retiro eliminado",
  },
} as const;

function ActivityList({
  goalId,
  locked,
  onEntryDeleted,
}: {
  goalId: string;
  /** A used goal keeps its entries as they are. */
  locked: boolean;
  onEntryDeleted: () => Promise<void>;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const entries = useQuery({
    queryKey: ["savings-entries", goalId],
    queryFn: () => clientFetch<Entry[]>(`/me/savings-goals/${goalId}/entries`),
  });

  const remove = useMutation({
    ...AT_ONCE,
    mutationFn: (entry: Entry) =>
      clientFetch(`/me/savings-goals/${goalId}/entries/${entry.id}`, { method: "DELETE" }),
    onSuccess: async (_data, entry) => {
      await onEntryDeleted();
      pushToast({ message: ENTRY[entry.kind].deleted, type: "info" });
      // What had the focus went with the entry.
      listRef.current?.focus();
    },
    onError: tellNotSaved,
  });

  if (entries.isLoading) return null;
  if (!entries.data) return <LoadError onRetry={() => void entries.refetch()} />;

  return (
    <div
      ref={listRef}
      role="region"
      aria-label="Movimientos de la meta"
      tabIndex={-1}
      className="outline-none"
    >
      {entries.data.length ? (
        <ul className="flex flex-col gap-2">
          {entries.data.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="flex min-w-24 flex-1 flex-col [overflow-wrap:anywhere]">
                <span>{ENTRY[entry.kind].label}</span>
                <span className="text-xs text-text-muted">
                  {formatDayMonthYear(entry.occurred_on)}
                </span>
                {entry.note ? <span className="text-xs text-text-muted">{entry.note}</span> : null}
              </div>
              <MoneyDisplay
                amountMinor={entry.amount_minor}
                currency={entry.currency}
                kind={entry.kind === "deposit" ? "income" : "expense"}
                className="font-semibold"
              />
              {locked ? null : (
                <ConfirmButton
                  label="Eliminar"
                  pendingLabel={remove.variables?.id === entry.id ? "Eliminando…" : undefined}
                  question={ENTRY[entry.kind].question}
                  confirmLabel="Sí, eliminar"
                  pending={remove.isPending}
                  onConfirm={() => remove.mutate(entry)}
                />
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-text-muted">Todavía no hay movimientos.</p>
      )}
    </div>
  );
}

export function GoalDetail({
  goal,
  activityOpen = false,
  onDeleted,
}: {
  goal: Goal;
  onDeleted: () => void;
  /** On the goal's own page the history is the point, so it starts open. */
  activityOpen?: boolean;
}) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<"deposit" | "withdrawal">("deposit");
  const [amount, setAmount] = useState(0);
  const [occurredOn, setOccurredOn] = useState(todayLocal());
  const [showActivity, setShowActivity] = useState(activityOpen);
  const [editing, setEditing] = useState(false);
  const used = goal.state === "usada";

  async function refreshSavings() {
    await queryClient.invalidateQueries({ queryKey: ["savings-goals"] });
  }

  async function refreshEntries() {
    await refreshSavings();
    await queryClient.invalidateQueries({ queryKey: ["savings-entries", goal.id] });
    // A withdrawal is also in Ingresos as "Retiro de ahorro".
    await queryClient.invalidateQueries({ queryKey: ["transactions"] });
    await queryClient.invalidateQueries({ queryKey: ["personal-finance"] });
  }

  const markUsed = useMutation({
    mutationFn: (used: boolean) =>
      clientFetch(`/me/savings-goals/${goal.id}/use`, {
        method: used ? "POST" : "DELETE",
        ...(used ? { body: JSON.stringify({}) } : {}),
      }),
    onSuccess: async (_data, used) => {
      await refreshSavings();
      pushToast({
        message: used ? "Meta marcada como usada" : "La meta vuelve a contar como ahorro",
        type: "success",
      });
    },
  });

  const addEntry = useMutation({
    mutationFn: () =>
      clientFetch(`/me/savings-goals/${goal.id}/entries`, {
        method: "POST",
        body: JSON.stringify({ kind, amount_minor: amount, occurred_on: occurredOn }),
      }),
    onSuccess: async () => {
      await refreshEntries();
      setAmount(0);
      pushToast({
        message:
          kind === "deposit"
            ? "Abono registrado"
            : "Retiro registrado: se suma a tus ingresos del mes",
        type: "success",
      });
    },
  });

  const remove = useMutation({
    ...AT_ONCE,
    mutationFn: () =>
      clientFetch(
        `/me/savings-goals/${goal.id}`, { method: "DELETE" }, { quietOn: ["goal_has_entries"] },
      ),
    onSuccess: async () => {
      pushToast({ message: "Meta eliminada", type: "info" });
      onDeleted();
      // Still mounted for a moment: refetching what was just deleted is a 404.
      await queryClient.invalidateQueries({
        queryKey: ["savings-goals"],
        predicate: ({ queryKey }) => queryKey[1] !== goal.id,
      });
    },
  });

  return (
    <div className="hub-card flex flex-col gap-4 p-4">
      {goal.state === "completado" ? (
        <div className="flex flex-col gap-2 rounded-xl bg-surface-sunken p-4">
          <p className="text-sm">
            ¿Ya usaste este ahorro para lo que era? Márcalo y dejará de contar como ahorro.
          </p>
          <Button
            type="button"
            disabled={markUsed.isPending}
            onClick={() => markUsed.mutate(true)}
          >
            Marcar como usada
          </Button>
        </div>
      ) : null}

      {used ? (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-sunken p-4">
          <p className="text-sm text-text-muted">
            Esta meta ya se usó. No recibe abonos ni retiros.
          </p>
          <Button
            type="button"
            variant="secondary"
            disabled={markUsed.isPending}
            onClick={() => markUsed.mutate(false)}
          >
            Deshacer
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            addEntry.mutate();
          }}
        >
          <Segmented
            label="Tipo de movimiento"
            options={KINDS}
            value={kind}
            onChange={setKind}
          />
          <MoneyInput
            label="Monto"
            value={amount}
            onChange={setAmount}
            currency={goal.currency}
            kind="savings"
          />
          <Input
            label="Fecha"
            type="date"
            required
            value={occurredOn}
            onChange={(event) => setOccurredOn(event.target.value)}
          />
          {addEntry.isError ? (
            <p role="alert" className="text-sm text-danger">
              {(addEntry.error as Error).message}
            </p>
          ) : null}
          <Button type="submit" disabled={addEntry.isPending || amount <= 0}>
            {addEntry.isPending ? "Guardando…" : kind === "deposit" ? "Abonar" : "Retirar"}
          </Button>
        </form>
      )}

      <div className="flex flex-col gap-2 border-t border-border pt-4">
        <button
          type="button"
          onClick={() => setShowActivity((v) => !v)}
          className="self-start text-sm font-semibold text-brand"
        >
          {showActivity ? "Ocultar actividad" : "Ver actividad"}
        </button>
        {showActivity ? (
          <ActivityList
            goalId={goal.id}
            locked={used}
            onEntryDeleted={async () => {
              // The reason the goal could not be deleted may be gone.
              remove.reset();
              await refreshEntries();
            }}
          />
        ) : null}
      </div>

      {used ? null : (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          {remove.isError ? (
            <p role="alert" className="text-sm text-danger">
              {remove.error instanceof ApiError && remove.error.type === "goal_has_entries"
                ? "No se puede borrar: elimina primero los movimientos de la meta."
                : whyNotSaved(remove.error)}
            </p>
          ) : null}
          <Button type="button" variant="secondary" onClick={() => setEditing(true)}>
            Editar meta
          </Button>
          <ConfirmButton
            label="Eliminar meta"
            pendingLabel="Eliminando…"
            question="¿Eliminar esta meta?"
            confirmLabel="Sí, eliminar"
            pending={remove.isPending}
            onConfirm={() => remove.mutate()}
          />
          <Sheet open={editing} onClose={() => setEditing(false)} title="Editar meta">
            <GoalForm goal={goal} onDone={() => setEditing(false)} />
          </Sheet>
        </div>
      )}
    </div>
  );
}

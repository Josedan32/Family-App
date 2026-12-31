"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { IconArrowDownLeft, IconArrowUpRight } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { Sheet } from "@/components/ui/Sheet";
import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { AT_ONCE, tellNotSaved, whyNotSaved } from "@/lib/api/notSaved";
import { formatDayMonthYear } from "@/lib/dates";
import { pushToast } from "@/lib/toast";

import { GoalEntryForm } from "./GoalEntryForm";
import { MoneyDisplay } from "./MoneyDisplay";
import { GoalCard, type Goal } from "./GoalCard";
import { GoalForm } from "./GoalForm";
import { HistoryCard } from "./HistoryCard";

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

const useEntries = (goalId: string) =>
  useQuery({
    queryKey: ["savings-entries", goalId],
    queryFn: () => clientFetch<Entry[]>(`/me/savings-goals/${goalId}/entries`),
  });

/** What the card does not say, from the same entries listed below it. */
function GoalFacts({ goal }: { goal: Goal }) {
  const entries = useEntries(goal.id);
  const last = entries.data?.find((entry) => entry.kind === "deposit");
  const facts = [
    ["Fecha meta", goal.target_date ? formatDayMonthYear(goal.target_date) : "Sin fecha"],
    [
      "Último abono",
      last ? (
        <>
          <MoneyDisplay amountMinor={last.amount_minor} currency={last.currency} />
          <span className="block text-xs font-normal text-text-muted">{formatDayMonthYear(last.occurred_on)}</span>
        </>
      ) : entries.data ? "Ninguno" : "—",
    ],
  ] as const;
  return (
    <dl className="grid grid-cols-2 gap-4 border-t border-border pt-4 text-sm lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
      {facts.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-1">
          <dt className="text-xs text-text-muted">{label}</dt>
          <dd className="font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Activity({
  goalId,
  locked,
  onEntryDeleted,
  className,
}: {
  goalId: string;
  /** A used goal keeps its entries as they are. */
  locked: boolean;
  onEntryDeleted: () => Promise<void>;
  className: string;
}) {
  const listRef = useRef<HTMLElement>(null);
  const entries = useEntries(goalId);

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

  return (
    <HistoryCard
      title="Movimientos"
      regionLabel="Movimientos de la meta"
      count={entries.data?.length ?? 0}
      editable={!locked}
      listRef={listRef}
      className={className}
    >
      {entries.isLoading ? null : !entries.data ? (
        <LoadError onRetry={() => void entries.refetch()} />
      ) : entries.data.length ? (
        <ul className="flex flex-col divide-y divide-border">
          {entries.data.map((entry) => (
            <li key={entry.id} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 py-2 text-sm">
              <span
                aria-hidden="true"
                className={`flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-surface-sunken text-base ${
                  entry.kind === "deposit" ? "text-savings" : "text-text-muted"
                }`}
              >
                {entry.kind === "deposit" ? <IconArrowDownLeft /> : <IconArrowUpRight />}
              </span>
              <div className="flex min-w-24 flex-1 flex-col [overflow-wrap:anywhere]">
                <span className="font-medium">{ENTRY[entry.kind].label}</span>
                <span className="text-xs text-text-muted">
                  {formatDayMonthYear(entry.occurred_on)}
                  {entry.note ? ` · ${entry.note}` : ""}
                </span>
              </div>
              <MoneyDisplay
                amountMinor={entry.amount_minor}
                currency={entry.currency}
                kind={entry.kind === "deposit" ? "income" : "expense"}
                className="font-semibold"
              />
              {locked ? null : (
                <ConfirmButton
                  quiet
                  className="history-remove"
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
    </HistoryCard>
  );
}

/**
 * A savings goal: how it is going across the top, what happened beside what
 * can be done. Below `lg` the form waits in a sheet behind its two buttons.
 */
export function GoalDetail({ goal, onDeleted }: { goal: Goal; onDeleted: () => void }) {
  const queryClient = useQueryClient();
  const [moving, setMoving] = useState<"deposit" | "withdrawal" | null>(null);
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
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_22.5rem] lg:grid-rows-[auto_auto_minmax(0,1fr)]">
      <div className="lg:col-span-2">
        <GoalCard goal={goal} titleAs="h1" facts={<GoalFacts goal={goal} />} />
      </div>

      <div className="flex flex-col gap-4 lg:col-start-2">
        {goal.state === "completado" ? (
          <div className="hub-card flex flex-col gap-3 p-4">
            <p className="text-sm">
              ¿Ya usaste este ahorro para lo que era? Márcalo y dejará de contar como ahorro.
            </p>
            <Button type="button" disabled={markUsed.isPending} onClick={() => markUsed.mutate(true)}>
              Marcar como usada
            </Button>
          </div>
        ) : null}

        {used ? (
          <div className="hub-card flex items-center justify-between gap-2 p-4">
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
          <>
            <div className="hub-card hidden p-4 lg:block">
              <GoalEntryForm goal={goal} />
            </div>
            <div className="grid grid-cols-2 gap-2 lg:hidden">
              <Button
                type="button"
                variant={goal.state === "completado" ? "secondary" : "primary"}
                onClick={() => setMoving("deposit")}
              >
                Abonar
              </Button>
              <Button type="button" variant="secondary" onClick={() => setMoving("withdrawal")}>
                Retirar
              </Button>
            </div>
            <Sheet animated open={moving !== null} onClose={() => setMoving(null)} title={goal.name}>
              {moving ? (
                <GoalEntryForm goal={goal} initialKind={moving} onDone={() => setMoving(null)} />
              ) : null}
            </Sheet>
          </>
        )}
      </div>

      <Activity
        className="lg:col-start-1 lg:row-span-2 lg:row-start-2 lg:max-h-full"
        goalId={goal.id}
        locked={used}
        onEntryDeleted={async () => {
          // The reason the goal could not be deleted may be gone.
          remove.reset();
          await refreshEntries();
        }}
      />

      {used ? null : (
        <div className="flex flex-col gap-2 lg:col-start-2">
          {remove.isError ? (
            <p role="alert" className="text-sm text-danger">
              {remove.error instanceof ApiError && remove.error.type === "goal_has_entries"
                ? "No se puede borrar: elimina primero los movimientos de la meta."
                : whyNotSaved(remove.error)}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setEditing(true)}>
              Editar meta
            </Button>
            <ConfirmButton
              className="flex-1"
              label="Eliminar meta"
              pendingLabel="Eliminando…"
              question="¿Eliminar esta meta?"
              confirmLabel="Sí, eliminar"
              pending={remove.isPending}
              onConfirm={() => remove.mutate()}
            />
          </div>
          <Sheet open={editing} onClose={() => setEditing(false)} title="Editar meta">
            <GoalForm goal={goal} onDone={() => setEditing(false)} />
          </Sheet>
        </div>
      )}
    </div>
  );
}

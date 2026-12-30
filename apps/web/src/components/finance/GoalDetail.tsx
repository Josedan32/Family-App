"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { LoadError } from "@/components/ui/LoadError";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Segmented } from "@/components/ui/Segmented";
import { clientFetch } from "@/lib/api/client";
import { formatDayMonthYear, todayLocal } from "@/lib/dates";
import { pushToast } from "@/lib/toast";

import { MoneyDisplay } from "./MoneyDisplay";
import type { Goal } from "./GoalCard";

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

function ActivityList({ goalId }: { goalId: string }) {
  const entries = useQuery({
    queryKey: ["savings-entries", goalId],
    queryFn: () => clientFetch<Entry[]>(`/me/savings-goals/${goalId}/entries`),
  });

  if (entries.isLoading) return null;
  if (!entries.data) return <LoadError onRetry={() => void entries.refetch()} />;
  if (!entries.data.length) {
    return <p className="text-sm text-text-muted">Todavía no hay movimientos.</p>;
  }

  return (
    <ul className="flex flex-col gap-2">
      {entries.data.map((entry) => (
        <li key={entry.id} className="flex items-center justify-between gap-2 text-sm">
          <div className="flex flex-col">
            <span>{entry.kind === "deposit" ? "Abono" : "Retiro"}</span>
            <span className="text-xs text-text-muted">{formatDayMonthYear(entry.occurred_on)}</span>
            {entry.note ? <span className="text-xs text-text-muted">{entry.note}</span> : null}
          </div>
          <MoneyDisplay
            amountMinor={entry.amount_minor}
            currency={entry.currency}
            kind={entry.kind === "deposit" ? "income" : "expense"}
            className="font-semibold"
          />
        </li>
      ))}
    </ul>
  );
}

export function GoalDetail({
  goal,
  activityOpen = false,
}: {
  goal: Goal;
  /** On the goal's own page the history is the point, so it starts open. */
  activityOpen?: boolean;
}) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<"deposit" | "withdrawal">("deposit");
  const [amount, setAmount] = useState(0);
  const [occurredOn, setOccurredOn] = useState(todayLocal());
  const [showActivity, setShowActivity] = useState(activityOpen);

  async function refreshSavings() {
    await queryClient.invalidateQueries({ queryKey: ["savings-goals"] });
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
      await queryClient.invalidateQueries({ queryKey: ["savings-goals"] });
      await queryClient.invalidateQueries({ queryKey: ["savings-entries", goal.id] });
      // A withdrawal also lands in Ingresos as "Retiro de ahorro".
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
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

      {goal.state === "usada" ? (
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
        {showActivity ? <ActivityList goalId={goal.id} /> : null}
      </div>
    </div>
  );
}

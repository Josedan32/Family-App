"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Segmented } from "@/components/ui/Segmented";
import { clientFetch } from "@/lib/api/client";
import { todayLocal } from "@/lib/dates";
import { pushToast } from "@/lib/toast";

import type { Goal } from "./GoalCard";

const KINDS = [
  { value: "deposit", label: "Abonar" },
  { value: "withdrawal", label: "Retirar" },
] as const;

/** A deposit into a savings goal, or a withdrawal from it. */
export function GoalEntryForm({
  goal,
  initialKind = "deposit",
  onDone,
}: {
  goal: Goal;
  initialKind?: "deposit" | "withdrawal";
  onDone?: () => void;
}) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState(initialKind);
  const [amount, setAmount] = useState(0);
  const [occurredOn, setOccurredOn] = useState(todayLocal());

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
      // What was saved comes out of what is left this month.
      await queryClient.invalidateQueries({ queryKey: ["personal-finance"] });
      setAmount(0);
      pushToast({
        message:
          kind === "deposit"
            ? "Abono registrado"
            : "Retiro registrado: se suma a tus ingresos del mes",
        type: "success",
      });
      onDone?.();
    },
  });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        addEntry.mutate();
      }}
    >
      <Segmented label="Tipo de movimiento" options={KINDS} value={kind} onChange={setKind} />
      <MoneyInput
        label="Monto"
        value={amount}
        onChange={setAmount}
        currency={goal.currency}
        kind="savings"
        hero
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
  );
}

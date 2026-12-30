"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { clientFetch } from "@/lib/api/client";
import {
  bankDifference,
  billedMinimum,
  type CreditCard,
  type CreditCardStatement,
} from "@/lib/creditCards";
import { formatDayLongMonth } from "@/lib/dates";
import { pushToast } from "@/lib/toast";

import { isIsoDate } from "./decimal";

/** The bank's figures for the latest statement, beside the estimated ones. */
export function BankFiguresForm({
  card,
  statement,
  onDone,
}: {
  card: CreditCard;
  statement: CreditCardStatement;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [minimum, setMinimum] = useState(billedMinimum(statement));
  const [total, setTotal] = useState(
    statement.confirmed_total_minor ?? statement.closing_balance_minor,
  );
  const [dueOn, setDueOn] = useState(statement.confirmed_due_on ?? statement.payment_due_on);

  const save = useMutation({
    mutationFn: () =>
      clientFetch(`/me/credit-cards/${card.id}/statements/${statement.id}/bank-figures`, {
        method: "PUT",
        body: JSON.stringify({
          minimum_payment_minor: minimum,
          total_payment_minor: total,
          payment_due_on: dueOn,
        }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["credit-cards"] });
      await queryClient.invalidateQueries({ queryKey: ["credit-card", card.id] });
      pushToast({ message: "Cifras del banco guardadas", type: "success" });
      onDone();
    },
  });

  const totalTooLow = total < minimum;
  const canSubmit = !totalTooLow && isIsoDate(dueOn);

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) save.mutate();
      }}
    >
      <p className="text-sm text-text-muted">
        Abre el extracto del banco del {formatDayLongMonth(statement.cycle_ends_on)}. Si algo no
        coincide, cámbialo: la app sigue desde tu cifra.
      </p>
      <MoneyInput
        label="Pago mínimo"
        value={minimum}
        onChange={setMinimum}
        currency={card.currency}
      />
      <MoneyInput
        label="Pago total"
        value={total}
        onChange={setTotal}
        currency={card.currency}
        error={totalTooLow ? "El total no puede ser menor que el mínimo" : undefined}
      />
      <Input
        label="Fecha límite de pago"
        type="date"
        required
        value={dueOn}
        onChange={(event) => setDueOn(event.target.value)}
      />
      <p role="status" className="rounded-xl bg-surface-sunken p-3 text-sm">
        {bankDifference(
          { minimumMinor: minimum, totalMinor: total, dueOn },
          statement,
          card.currency,
        ) ?? "Coincide con el estimado."}
      </p>
      {save.isError ? (
        <p role="alert" className="text-sm text-danger">
          {(save.error as Error).message}
        </p>
      ) : null}
      <Button type="submit" disabled={!canSubmit || save.isPending}>
        {save.isPending ? "Guardando…" : "Guardar"}
      </Button>
    </form>
  );
}

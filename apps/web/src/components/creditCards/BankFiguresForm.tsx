"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { clientFetch } from "@/lib/api/client";
import {
  bankDifference,
  billedMinimum,
  type CreditCard,
  type CreditCardDetail,
  type CreditCardStatement,
} from "@/lib/creditCards";
import { formatDayLongMonth, formatDayMonth } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { pushToast } from "@/lib/toast";

import { isIsoDate } from "./decimal";

interface LateEntry {
  id: string;
  name: string;
  day: string;
  amountMinor: number;
}

/** Dated by the cut-off but counted after it, because that statement had
 *  already closed. Confirming its figures puts them back in it. */
function lateEntries(detail: CreditCardDetail, cutoff: string): LateEntry[] {
  return [
    ...detail.purchases.map((p) => ({ ...p, name: p.description, day: p.purchased_on })),
    ...detail.payments.map((p) => ({ ...p, name: "Pago", day: p.paid_on })),
  ]
    .filter((entry) => entry.day <= cutoff && entry.counts_on > cutoff)
    .map(({ id, name, day, amount_minor }) => ({ id, name, day, amountMinor: amount_minor }));
}

function LateEntries({
  entries,
  currency,
  next,
  onToggle,
}: {
  entries: LateEntry[];
  currency: string;
  next: ReadonlySet<string>;
  onToggle: (id: string) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="pb-1 text-sm font-medium">¿Cuáles de estas salen en tu extracto?</legend>
      {entries.map(({ id, name, day, amountMinor }) => (
        <label key={id} className="flex min-h-11 items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={!next.has(id)}
            onChange={() => onToggle(id)}
            className="h-5 w-5 flex-none accent-brand"
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium">{name}</span>
            <span className="text-text-muted">{formatDayMonth(day)}</span>
          </span>
          <span className="tabular whitespace-nowrap font-semibold">
            {formatMoney(amountMinor, currency)}
          </span>
        </label>
      ))}
      <p className="text-xs text-text-muted">Las que desmarques cuentan para el próximo.</p>
    </fieldset>
  );
}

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

  const [next, setNext] = useState<ReadonlySet<string>>(new Set());

  // Only the first confirmation moves entries.
  const asks = statement.confirmed_at === null;
  const detail = useQuery({
    queryKey: ["credit-card", card.id],
    queryFn: () => clientFetch<CreditCardDetail>(`/me/credit-cards/${card.id}`),
    enabled: asks,
  });
  const late = asks && detail.data ? lateEntries(detail.data, statement.cycle_ends_on) : [];

  function toggle(id: string) {
    setNext((current) => {
      const changed = new Set(current);
      if (!changed.delete(id)) changed.add(id);
      return changed;
    });
  }

  const save = useMutation({
    mutationFn: () =>
      clientFetch(`/me/credit-cards/${card.id}/statements/${statement.id}/bank-figures`, {
        method: "PUT",
        body: JSON.stringify({
          minimum_payment_minor: minimum,
          total_payment_minor: total,
          payment_due_on: dueOn,
          billed_next: [...next],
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
  // Without the list, the ones for the next statement would move unasked.
  const canSubmit = !totalTooLow && isIsoDate(dueOn) && (!asks || detail.isSuccess);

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
      {late.length ? (
        <LateEntries entries={late} currency={card.currency} next={next} onToggle={toggle} />
      ) : null}
      {detail.isError ? (
        <p role="alert" className="text-sm text-danger">
          No pudimos cargar tus compras.{" "}
          <button
            type="button"
            onClick={() => void detail.refetch()}
            className="min-h-11 font-semibold underline"
          >
            Reintentar
          </button>
        </p>
      ) : null}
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

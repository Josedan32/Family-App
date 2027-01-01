"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { clientFetch } from "@/lib/api/client";
import { inConfirmedStatement, moneyGap, type CreditCard } from "@/lib/creditCards";
import { formatDayLongMonth, todayLocal } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { pushToast } from "@/lib/toast";

import { BilledNextQuestion } from "./BilledNextQuestion";
import { isIsoDate } from "./decimal";

type Choice = "month" | "all" | "other";

/** Where a payment leaves the card, before it is saved. */
function effectOf(card: CreditCard, choice: Choice, amount: number, today: string): string {
  const left = card.remaining_minimum_minor;
  const debt = card.total_debt_minor;
  if (choice === "all") return "Quedas en cero.";
  if (amount === 0) return "Escribe cuánto pagaste.";
  if (amount < left) {
    const missing = `Te faltan ${formatMoney(moneyGap(left, amount), card.currency)} para quedar al día.`;
    if (!card.payment_due_on) return missing;
    const date = formatDayLongMonth(card.payment_due_on);
    return card.payment_due_on < today
      ? `${missing} El pago venció el ${date}.`
      : `${missing} Si no los pagas antes del ${date}, el banco cobra mora.`;
  }
  if (debt === 0) return "Queda como saldo a favor.";
  if (amount >= debt) {
    // Only settling everything stops the installments still to come.
    return card.deferred_minor === 0
      ? "Quedas en cero."
      : "Quedas al día. Para quedar en cero, elige Toda la deuda.";
  }
  if (left > 0) return "Quedas al día.";
  return card.latest_statement
    ? "Ya cubriste este mes. Este pago baja el resto de tu deuda."
    : "Este pago baja tu deuda.";
}

export function PaymentForm({ card, onDone }: { card: CreditCard; onDone: () => void }) {
  const queryClient = useQueryClient();
  const today = todayLocal();
  const month = card.remaining_minimum_minor;
  const debt = card.total_debt_minor;
  const [choice, setChoice] = useState<Choice>(month > 0 ? "month" : "other");
  const [typed, setTyped] = useState(0);
  const [amountTouched, setAmountTouched] = useState(false);
  const [paidOn, setPaidOn] = useState(today);
  const [note, setNote] = useState("");
  const [billedNext, setBilledNext] = useState(false);
  const amount = choice === "month" ? month : choice === "all" ? debt : typed;

  // Settling everything pays the open cycle too, whatever its date.
  const asks = choice !== "all" && inConfirmedStatement(card, paidOn);

  const create = useMutation({
    mutationFn: () =>
      clientFetch(`/me/credit-cards/${card.id}/payments`, {
        method: "POST",
        body: JSON.stringify({
          amount_minor: amount,
          paid_on: paidOn,
          note: note || null,
          settles_all: choice === "all",
          billed_next: asks && billedNext,
        }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["credit-cards"] });
      await queryClient.invalidateQueries({ queryKey: ["credit-card", card.id] });
      await queryClient.invalidateQueries({ queryKey: ["personal-finance"] });
      pushToast({ message: "Pago registrado", type: "success" });
      onDone();
    },
  });

  const canSubmit = amount > 0 && isIsoDate(paidOn);
  const options: { value: Choice; label: string; hint: string; figure?: number }[] = [
    { value: "month", label: "Este mes", hint: "El pago mínimo de tu banco", figure: month },
    { value: "all", label: "Toda la deuda", hint: "Incluye las cuotas que faltan", figure: debt },
    { value: "other", label: "Otro valor", hint: "Un abono distinto" },
  ];
  const offered = options.filter(({ figure }) => figure === undefined || figure > 0);

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        setAmountTouched(true);
        if (canSubmit) create.mutate();
      }}
    >
      {offered.length > 1 ? (
        <div role="radiogroup" aria-label="Cuánto pagaste" className="flex flex-col gap-2">
          {offered.map(({ value, label, hint, figure }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={choice === value}
              onClick={() => setChoice(value)}
              className={`hub-press flex min-h-[60px] flex-wrap items-center gap-x-3 rounded-xl border-2 px-3.5 py-2 text-left ${
                choice === value
                  ? "border-brand bg-brand-tint"
                  : "border-transparent bg-surface-sunken"
              }`}
            >
              <span className="flex min-w-32 flex-1 flex-col">
                <span className="font-semibold">{label}</span>
                <span className="text-sm text-text-muted">{hint}</span>
              </span>
              {figure !== undefined ? (
                <span className="tabular whitespace-nowrap font-bold">
                  {formatMoney(figure, card.currency)}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}

      {choice === "other" ? (
        <MoneyInput
          label="Valor del pago"
          kind="debt"
          hero
          value={typed}
          onChange={setTyped}
          onBlur={() => setAmountTouched(true)}
          currency={card.currency}
          error={amountTouched && typed <= 0 ? "Ingresa un valor mayor a cero" : undefined}
          required
        />
      ) : null}
      <p role="status" className="rounded-xl bg-surface-sunken p-3 text-sm font-medium">
        {asks && !billedNext && amount > 0
          ? "Ya está en las cifras de tu banco: tu deuda no cambia."
          : effectOf(card, choice, amount, today)}
      </p>

      <Input
        label="Fecha"
        type="date"
        required
        value={paidOn}
        onChange={(event) => setPaidOn(event.target.value)}
      />
      {asks ? (
        <BilledNextQuestion card={card} day={paidOn} value={billedNext} onChange={setBilledNext} />
      ) : null}
      <Input
        label="Nota (opcional)"
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />

      {create.isError ? (
        <p role="alert" className="text-sm text-danger">
          {(create.error as Error).message}
        </p>
      ) : null}
      <Button type="submit" disabled={!canSubmit || create.isPending}>
        {create.isPending ? "Guardando…" : "Guardar pago"}
      </Button>
    </form>
  );
}

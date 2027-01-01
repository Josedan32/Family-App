"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { CategoryPicker } from "@/components/finance/CategoryPicker";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { clientFetch } from "@/lib/api/client";
import { inConfirmedStatement, type CreditCard, type CreditCardQuote } from "@/lib/creditCards";
import { formatDayLongMonth, todayLocal } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { pushToast } from "@/lib/toast";

import { FigureRow } from "./CardSection";
import { BilledNextQuestion } from "./BilledNextQuestion";
import { Chips } from "./Chips";
import { isDay, isIsoDate } from "./decimal";

interface Category {
  id: string;
  name: string;
  kind: string;
  is_contribution_category: boolean;
}

const KINDS = [
  { value: "purchase", label: "Compra" },
  { value: "advance", label: "Avance" },
  { value: "charge", label: "Cargo" },
  { value: "opening", label: "Deuda que ya tenía" },
] as const;
export type PurchaseKind = (typeof KINDS)[number]["value"];

const COUNTS = ["1", "3", "6", "12", "24", "other"].map((value) => ({
  value,
  label: value === "other" ? "Otro" : value,
}));
const MAX_INSTALLMENTS = 60;
const TYPING_MS = 300;

/** The value once it has stopped changing: not a quote per keystroke. */
function useSettled<Value>(value: Value): Value {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), TYPING_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

function QuoteFigures({ quote }: { quote: CreditCardQuote }) {
  const money = (amount: number) => formatMoney(amount, quote.currency);
  const [first, second] = quote.installments;
  const statement = `el extracto del ${formatDayLongMonth(first.due_on)}`;
  if (!second) {
    return (
      <>
        Pagas {money(first.total_minor)} en {statement}
        {quote.total_interest_minor > 0
          ? `: ${money(quote.total_interest_minor)} son interés.`
          : ", sin interés."}
      </>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <dl className="flex flex-col gap-2">
        <FigureRow label="Primera cuota" value={money(first.total_minor)} />
        <FigureRow label="Segunda cuota" value={money(second.total_minor)} />
        <FigureRow strong label="Interés total" value={money(quote.total_interest_minor)} />
        <FigureRow label="En total pagas" value={money(quote.total_minor)} />
      </dl>
      <p className="text-text-muted">La primera va en {statement}.</p>
    </div>
  );
}

export function PurchaseForm({
  card,
  initialKind = "purchase",
  onDone,
}: {
  card: CreditCard;
  initialKind?: PurchaseKind;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<PurchaseKind>(initialKind);
  const [amount, setAmount] = useState(0);
  const [amountTouched, setAmountTouched] = useState(false);
  const [purchasedOn, setPurchasedOn] = useState(todayLocal());
  const [count, setCount] = useState("1");
  const [customCount, setCustomCount] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [billedNext, setBilledNext] = useState(false);
  const asks = inConfirmedStatement(card, purchasedOn);

  const categories = useQuery({
    queryKey: ["categories", "expense"],
    queryFn: () => clientFetch<Category[]>("/categories?kind=expense"),
  });

  const typedCount = count === "other" ? customCount : count;
  // The bank bills a charge whole.
  const installments = kind === "charge" ? 1 : Number(typedCount);
  const countValid = kind === "charge" || isDay(typedCount, MAX_INSTALLMENTS);
  const tooMany = amount > 0 && countValid && installments > amount;
  const valid = amount > 0 && countValid && !tooMany && isIsoDate(purchasedOn);

  const plan = JSON.stringify({
    card_id: card.id,
    amount_minor: amount,
    kind,
    purchased_on: purchasedOn,
    installments_total: installments,
    billed_next: asks && billedNext,
  });
  const settledPlan = useSettled(plan);
  const settled = settledPlan === plan;
  const quote = useQuery({
    queryKey: ["credit-card-quote", settledPlan],
    queryFn: () =>
      clientFetch<CreditCardQuote>("/me/credit-cards/quote", { method: "POST", body: settledPlan }),
    enabled: valid && settled,
    retry: false,
  });
  // Nobody saves before seeing what it costs, unless it cannot be worked out.
  const quoted = settled && (quote.isSuccess || quote.isError);

  const create = useMutation({
    mutationFn: () =>
      clientFetch(`/me/credit-cards/${card.id}/purchases`, {
        method: "POST",
        body: JSON.stringify({
          description: description.trim() || KINDS.find(({ value }) => value === kind)?.label,
          category_id: categoryId || null,
          amount_minor: amount,
          purchased_on: purchasedOn,
          kind,
          installments_total: installments,
          billed_next: asks && billedNext,
        }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["credit-cards"] });
      await queryClient.invalidateQueries({ queryKey: ["credit-card", card.id] });
      pushToast({ message: "Agregado a la tarjeta", type: "success" });
      onDone();
    },
  });

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        setAmountTouched(true);
        if (valid && quoted) create.mutate();
      }}
    >
      <Chips label="Tipo" options={KINDS} value={kind} onChange={setKind} />
      {kind === "opening" ? (
        <div className="-mt-2 flex flex-col gap-0.5 rounded-xl bg-surface-sunken p-3 text-sm">
          <span className="font-semibold">¿Ya debías algo?</span>
          <span className="text-text-muted">
            Pon lo que te falta por pagar y en cuántas cuotas, no el valor original.
          </span>
        </div>
      ) : null}
      <MoneyInput
        label="Valor"
        kind="debt"
        hero
        value={amount}
        onChange={setAmount}
        onBlur={() => setAmountTouched(true)}
        currency={card.currency}
        error={amountTouched && amount <= 0 ? "Ingresa un valor mayor a cero" : undefined}
        required
      />
      <Input
        label="Fecha"
        type="date"
        required
        value={purchasedOn}
        onChange={(event) => setPurchasedOn(event.target.value)}
      />
      <BilledNextQuestion
        card={card}
        day={purchasedOn}
        value={billedNext}
        onChange={setBilledNext}
      />
      {kind !== "charge" ? (
        <Chips label="Cuotas" options={COUNTS} value={count} onChange={setCount} />
      ) : null}
      {kind !== "charge" && count === "other" ? (
        <Input
          label="Número de cuotas"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_INSTALLMENTS}
          value={customCount}
          onChange={(event) => setCustomCount(event.target.value)}
          error={
            customCount !== "" && !countValid
              ? `Elige entre 1 y ${MAX_INSTALLMENTS} cuotas`
              : undefined
          }
        />
      ) : null}

      <div role="status" className="rounded-xl bg-surface-sunken p-3 text-sm">
        {tooMany ? (
          "El valor no alcanza para tantas cuotas."
        ) : !valid ? (
          "Escribe el valor y verás cuánto pagas."
        ) : asks && !billedNext && installments === 1 ? (
          "Ya está en las cifras de tu banco: tu deuda no cambia."
        ) : settled && quote.data ? (
          <QuoteFigures quote={quote.data} />
        ) : settled && quote.isError ? (
          "No pudimos calcular las cuotas."
        ) : (
          "Calculando…"
        )}
      </div>
      {kind === "advance" ? (
        <p className="-mt-3 text-xs text-text-muted">
          Tu banco puede sumar una comisión por el avance.
        </p>
      ) : null}

      <Input
        label="Nombre (opcional)"
        maxLength={200}
        value={description}
        onChange={(event) => setDescription(event.target.value)}
      />
      <CategoryPicker
        categories={categories.data}
        value={categoryId}
        onChange={setCategoryId}
        label="Categoría (opcional)"
      />

      {create.isError ? (
        <p role="alert" className="text-sm text-danger">
          {(create.error as Error).message}
        </p>
      ) : null}
      <Button type="submit" disabled={!valid || !quoted || create.isPending}>
        {create.isPending ? "Guardando…" : "Guardar"}
      </Button>
    </form>
  );
}

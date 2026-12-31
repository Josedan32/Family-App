"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { CategoryPicker } from "@/components/finance/CategoryPicker";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { formatDayMonthYear, todayLocal } from "@/lib/dates";
import {
  isRecurringFrequency,
  nextRecurringDate,
  RECURRING_FREQUENCIES,
  RECURRING_RULES_KEY,
  type RecurringFrequency,
} from "@/lib/recurring";
import { pushToast } from "@/lib/toast";

import { rejectionMessage, saveMemberContribution } from "./memberContribution";

export interface Category {
  id: string;
  name: string;
  kind: string;
  is_contribution_category: boolean;
}

interface EditableTransaction {
  id: string;
  categories: { id: string; name: string }[];
  amount_minor: number;
  occurred_on: string;
  name: string | null;
  note: string | null;
  is_recurring: boolean;
  frequency: string | null;
  payment_method: string;
  recurring_rule_id?: string | null;
  recurring_on?: string | null;
}

/** What another form already knows about a movement that does not exist yet. */
export interface TransactionDraft {
  amount_minor: number;
  category_ids: string[];
  occurred_on: string;
  note: string;
  name?: string;
  is_recurring?: boolean;
  frequency?: string | null;
  payment_method: PaymentMethod;
  as_contribution: boolean;
}

export const PAYMENT_METHODS = ["cash", "nequi", "bancolombia"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "Efectivo",
  nequi: "Nequi",
  bancolombia: "Bancolombia",
};

export function isPaymentMethod(value: string | null | undefined): value is PaymentMethod {
  return PAYMENT_METHODS.includes(value as PaymentMethod);
}

export function TransactionForm({
  kind,
  currency,
  transaction,
  initial,
  onDone,
}: {
  kind: "income" | "expense";
  currency: string;
  /** Present in edit mode: prefills the form and PATCHes instead of creating. */
  transaction?: EditableTransaction;
  /** Create mode only: starting values. */
  initial?: TransactionDraft;
  onDone: (paymentMethod: PaymentMethod) => void;
}) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState(transaction?.amount_minor ?? initial?.amount_minor ?? 0);
  const [amountTouched, setAmountTouched] = useState(false);
  const [categoryIds, setCategoryIds] = useState<string[]>(
    transaction?.categories.map((c) => c.id) ?? initial?.category_ids ?? [],
  );
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [occurredOn, setOccurredOn] = useState(
    transaction?.occurred_on ?? initial?.occurred_on ?? todayLocal(),
  );
  const [name, setName] = useState(transaction?.name ?? initial?.name ?? "");
  const [note, setNote] = useState(transaction?.note ?? initial?.note ?? "");
  const ofRule = Boolean(transaction?.recurring_rule_id);
  // Saving it ticked starts a rule. One saved as "once", or whose rule was
  // deleted, only starts another if they tick it.
  const startsTicked = transaction
    ? transaction.is_recurring &&
      !transaction.recurring_on &&
      isRecurringFrequency(transaction.frequency)
    : (initial?.is_recurring ?? false);
  const [isRecurring, setIsRecurring] = useState(startsTicked);
  const startingFrequency = transaction ? transaction.frequency : initial?.frequency;
  const [frequency, setFrequency] = useState<RecurringFrequency>(
    isRecurringFrequency(startingFrequency) ? startingFrequency : "monthly",
  );
  const leavesRecurrence =
    ofRule || (Boolean(transaction?.is_recurring) && !startsTicked && !isRecurring);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    isPaymentMethod(transaction?.payment_method) 
      ? transaction.payment_method
      : initial?.payment_method ?? "cash",
  );
  // Only when creating an expense: it becomes a household expense the member
  // paid, which counts toward their quota in the open period (FR-M4-12).
  const canBeContribution = !transaction && kind === "expense";
  const [asContribution, setAsContribution] = useState(
    canBeContribution && (initial?.as_contribution ?? false),
  );

  const amountError =
    amountTouched && amount <= 0 ? "Ingresa un monto mayor a cero" : undefined;
  const categoryError =
    categoryTouched && categoryIds.length === 0 ? "Elige al menos una categoría" : undefined;
  const canSubmit = amount > 0 && categoryIds.length > 0;

  const categories = useQuery({
    queryKey: ["categories", kind],
    queryFn: () => clientFetch<Category[]>(`/categories?kind=${kind}`),
  });

  const save = useMutation({
    mutationFn: () =>
      asContribution
        ? saveMemberContribution({
            // Household expenses carry exactly one category.
            category_id: categoryIds[0],
            amount_minor: amount,
            occurred_on: occurredOn,
            name: name || null,
            note: note || null,
            payment_method: paymentMethod,
          })
        : transaction
        ? clientFetch(`/me/transactions/${transaction.id}`, {
            method: "PATCH",
            body: JSON.stringify({
              category_ids: categoryIds,
              amount_minor: amount,
              occurred_on: occurredOn,
              name: name || null,
              note: note || null,
              ...(leavesRecurrence
                ? {}
                : { is_recurring: isRecurring, frequency: isRecurring ? frequency : null }),
              payment_method: paymentMethod,
            }),
          })
        : clientFetch("/me/transactions", {
            method: "POST",
            body: JSON.stringify({
              kind,
              category_ids: categoryIds,
              amount_minor: amount,
              occurred_on: occurredOn,
              name: name || null,
              note: note || null,
              is_recurring: isRecurring,
              frequency: isRecurring ? frequency : null,
              payment_method: paymentMethod,
            }),
          }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
      await queryClient.invalidateQueries({ queryKey: ["personal-finance"] });
      await queryClient.invalidateQueries({ queryKey: RECURRING_RULES_KEY });
      if (asContribution) {
        pushToast({ message: "Gasto registrado como tu aporte", type: "success" });
      }
      onDone(paymentMethod);
    },
  });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setAmountTouched(true);
        setCategoryTouched(true);
        if (canSubmit) save.mutate();
      }}
    >
      <MoneyInput
        label="Monto"
        value={amount}
        onChange={setAmount}
        onBlur={() => setAmountTouched(true)}
        currency={currency}
        kind={kind}
        hero
        error={amountError}
        required
      />

      {canBeContribution ? (
        <label className="flex items-start gap-2 rounded-xl border border-border bg-surface p-4">
          <input
            type="checkbox"
            checked={asContribution}
            onChange={(event) => {
              setAsContribution(event.target.checked);
              if (event.target.checked) setCategoryIds((ids) => ids.slice(0, 1));
            }}
            className="mt-0.5 h-5 w-5 flex-none"
          />
          <span className="flex flex-col gap-0.5">
            <span className="text-sm font-semibold">Este gasto fue mi aporte al hogar</span>
            <span className="text-xs text-text-muted">
              Se anota en los gastos del hogar y cuenta para tu cuota del periodo abierto.
            </span>
          </span>
        </label>
      ) : null}

      {asContribution ? (
        <CategoryPicker
          categories={categories.data}
          value={categoryIds[0] ?? ""}
          onChange={(id) => setCategoryIds([id])}
        />
      ) : (
        <CategoryPicker
          categories={categories.data}
          mode="multi"
          value={categoryIds}
          onChange={setCategoryIds}
        />
      )}
      {categoryError ? (
        <p role="alert" className="-mt-2 text-xs font-medium text-danger">
          {categoryError}
        </p>
      ) : null}

      {/* Native date input: iOS's own picker beats anything custom. */}
      <Input
        label="Fecha"
        type="date"
        required
        value={occurredOn}
        onChange={(event) => setOccurredOn(event.target.value)}
      />
      <Input
        label="Nombre (opcional)"
        maxLength={120}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Input
        label="Nota (opcional)"
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />

      <div className="flex flex-col gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
          Método de pago
        </span>
        <div role="radiogroup" aria-label="Método de pago" className="grid grid-cols-3 gap-2">
          {PAYMENT_METHODS.map((value) => {
            const selected = paymentMethod === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setPaymentMethod(value)}
                className={`min-h-[48px] rounded-xl border px-1 text-sm font-medium ${
                  selected
                    ? "border-brand bg-brand font-bold text-brand-contrast"
                    : "border-border bg-surface text-text active:bg-surface-sunken"
                }`}
              >
                {PAYMENT_METHOD_LABEL[value]}
              </button>
            );
          })}
        </div>
      </div>

      {asContribution ? null : ofRule ? (
        <p className="rounded-xl border border-border bg-surface p-4 text-sm text-text-muted">
          Es un movimiento recurrente. Aquí solo cambia este movimiento; los próximos se cambian en
          Finanzas, en «Recurrentes».
        </p>
      ) : (
        <>
          <label className="flex items-start gap-2 rounded-xl border border-border bg-surface p-4">
            <input
              type="checkbox"
              checked={isRecurring}
              onChange={(event) => setIsRecurring(event.target.checked)}
              className="mt-0.5 h-5 w-5 flex-none"
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-semibold">Es un movimiento recurrente</span>
              <span className="text-xs text-text-muted">Se repite con la frecuencia que elijas.</span>
            </span>
          </label>

          {isRecurring ? (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Frecuencia
              </span>
              <div role="radiogroup" aria-label="Frecuencia" className="grid grid-cols-2 gap-2">
                {RECURRING_FREQUENCIES.map(({ value, label }) => {
                  const selected = frequency === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setFrequency(value)}
                      className={`min-h-[48px] rounded-xl border px-1 text-sm font-medium ${
                        selected
                          ? "border-brand bg-brand font-bold text-brand-contrast"
                          : "border-border bg-surface text-text active:bg-surface-sunken"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              {occurredOn ? (
                <p aria-live="polite" className="text-sm text-text-muted">
                  El próximo se creará solo el{" "}
                  {formatDayMonthYear(nextRecurringDate(frequency, occurredOn, todayLocal()))}
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      )}

      {save.isError ? (
        <p role="alert" className="text-sm text-danger">
          {save.error instanceof ApiError ? rejectionMessage(save.error) : save.error.message}
        </p>
      ) : null}

      <Button type="submit" disabled={save.isPending || !canSubmit} className="sticky bottom-0 z-10">
        {save.isPending ? "Guardando…" : transaction ? "Guardar cambios" : "Guardar"}
      </Button>
    </form>
  );
}

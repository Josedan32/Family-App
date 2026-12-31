"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { CategoryPicker } from "@/components/finance/CategoryPicker";
import {
  PAYMENT_METHOD_LABEL,
  PAYMENT_METHODS,
  type Category,
} from "@/components/finance/TransactionForm";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Segmented } from "@/components/ui/Segmented";
import { clientFetch } from "@/lib/api/client";
import { todayLocal } from "@/lib/dates";
import { RECURRING_FREQUENCIES, RECURRING_RULES_KEY } from "@/lib/recurring";
import { pushToast } from "@/lib/toast";

import { PERSONAL_FINANCE_KEY } from "./useFinanceOverview";
import type { RecurringRule } from "./useRecurringRules";

const METHODS = PAYMENT_METHODS.map((value) => ({ value, label: PAYMENT_METHOD_LABEL[value] }));

export function RecurringRuleForm({ rule, onDone }: { rule: RecurringRule; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState(rule.amount_minor);
  const [categoryIds, setCategoryIds] = useState(rule.categories.map((c) => c.id));
  const [name, setName] = useState(rule.name ?? "");
  const [note, setNote] = useState(rule.note ?? "");
  const [method, setMethod] = useState(rule.payment_method);
  const [frequency, setFrequency] = useState(rule.frequency);
  const [nextOn, setNextOn] = useState(rule.next_on);
  const [checked, setChecked] = useState(false);

  const categories = useQuery({
    queryKey: ["categories", rule.kind],
    queryFn: () => clientFetch<Category[]>(`/categories?kind=${rule.kind}`),
  });

  const save = useMutation({
    mutationFn: () =>
      clientFetch(`/me/recurring-rules/${rule.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          amount_minor: amount,
          category_ids: categoryIds,
          name: name || null,
          note: note || null,
          payment_method: method,
          frequency,
          // Sending it makes that day the one that repeats.
          ...(nextOn === rule.next_on ? {} : { next_on: nextOn }),
        }),
      }),
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: PERSONAL_FINANCE_KEY });
      await queryClient.invalidateQueries({ queryKey: RECURRING_RULES_KEY });
      pushToast({ message: "Recurrente actualizado", type: "success" });
      onDone();
    },
  });

  const dateError = !nextOn
    ? "Elige una fecha"
    : nextOn !== rule.next_on && nextOn < todayLocal()
      ? "La próxima fecha no puede ser anterior a hoy"
      : undefined;

  return (
    <form
      noValidate
      aria-label="Editar recurrente"
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setChecked(true);
        if (amount > 0 && categoryIds.length > 0 && !dateError && !save.isPending) save.mutate();
      }}
    >
      <p className="text-sm text-text-muted">
        Vale para los próximos. Los movimientos ya creados no cambian.
      </p>
      <MoneyInput
        label="Monto"
        value={amount}
        onChange={setAmount}
        currency={rule.currency}
        kind={rule.kind === "income" ? "income" : "expense"}
        error={checked && amount <= 0 ? "Ingresa un monto mayor a cero" : undefined}
      />
      <CategoryPicker
        categories={categories.data}
        mode="multi"
        value={categoryIds}
        onChange={setCategoryIds}
      />
      {checked && categoryIds.length === 0 ? (
        <p role="alert" className="-mt-2 text-xs font-medium text-danger">
          Elige al menos una categoría
        </p>
      ) : null}
      <Segmented
        label="Frecuencia"
        options={RECURRING_FREQUENCIES}
        value={frequency as (typeof RECURRING_FREQUENCIES)[number]["value"]}
        onChange={setFrequency}
      />
      <Input
        label="Próxima fecha"
        type="date"
        value={nextOn}
        onChange={(event) => setNextOn(event.target.value)}
        error={checked ? dateError : undefined}
        helperText="Si la cambias, ese será el día que se repite."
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
      <Segmented
        label="Método de pago"
        options={METHODS}
        value={method as (typeof METHODS)[number]["value"]}
        onChange={setMethod}
      />
      {save.isError ? (
        <p role="alert" className="text-sm text-danger">
          No se guardaron los cambios. Inténtalo de nuevo.
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Guardando…" : "Guardar cambios"}
        </Button>
      </div>
    </form>
  );
}

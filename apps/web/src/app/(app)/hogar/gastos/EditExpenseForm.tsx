"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { CategoryPicker } from "@/components/finance/CategoryPicker";
import { expenseSource, type HouseholdExpense } from "@/components/finance/HouseholdExpenseRow";
import { MoneyDisplay } from "@/components/finance/MoneyDisplay";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { LoadError } from "@/components/ui/LoadError";
import { clientFetch } from "@/lib/api/client";
import { AT_ONCE, whyNotSaved } from "@/lib/api/notSaved";
import { pushToast } from "@/lib/toast";

interface Category {
  id: string;
  name: string;
  kind: string;
  is_contribution_category: boolean;
}

export function EditExpenseForm({
  expense,
  onSaved,
}: {
  expense: HouseholdExpense;
  onSaved: () => void;
}) {
  const [categoryId, setCategoryId] = useState(expense.category_id);
  const [occurredOn, setOccurredOn] = useState(expense.occurred_on);
  const [name, setName] = useState(expense.name ?? "");
  const [note, setNote] = useState(expense.note ?? "");

  const categories = useQuery({
    queryKey: ["categories", "expense"],
    queryFn: () => clientFetch<Category[]>("/categories?kind=expense"),
  });

  const save = useMutation({
    ...AT_ONCE,
    mutationFn: () =>
      clientFetch(
        `/household-expenses/${expense.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            category_id: categoryId,
            occurred_on: occurredOn,
            name: name || null,
            note: note || null,
          }),
        },
        { quietOn: ["period_closed"] },
      ),
    onSuccess: () => {
      // The page lists one month, so a date of another takes it out of there.
      const moved = occurredOn.slice(0, 7) !== expense.occurred_on.slice(0, 7);
      pushToast({
        message: moved
          ? "Gasto actualizado. Ya no está en la lista de este mes"
          : "Gasto actualizado",
        type: "success",
      });
      onSaved();
    },
  });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <div className="flex flex-col gap-1 rounded-xl bg-surface-sunken p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <MoneyDisplay
            amountMinor={expense.amount_minor}
            currency={expense.currency}
            className="text-lg font-bold"
          />
          <span className="text-sm font-semibold">{expenseSource(expense)}</span>
        </div>
        <p className="text-sm text-text-muted">
          Para cambiar el monto, elimina el gasto y regístralo de nuevo.
        </p>
      </div>

      {categories.isError ? (
        <LoadError onRetry={() => void categories.refetch()} />
      ) : (
        <CategoryPicker categories={categories.data} value={categoryId} onChange={setCategoryId} />
      )}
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

      {save.isError ? (
        <p role="alert" className="text-sm text-danger">
          {whyNotSaved(save.error)}
        </p>
      ) : null}

      <Button type="submit" disabled={save.isPending || !occurredOn}>
        {save.isPending ? "Guardando…" : "Guardar"}
      </Button>
    </form>
  );
}

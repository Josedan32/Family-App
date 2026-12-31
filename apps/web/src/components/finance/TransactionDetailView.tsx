"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useModuleOff } from "@/components/layout/ModulesProvider";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { IconChevronRight } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { Sheet } from "@/components/ui/Sheet";
import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { formatDayMonthYear } from "@/lib/dates";
import { frequencyLabel } from "@/lib/recurring";
import { pushToast } from "@/lib/toast";

import { MoneyDisplay } from "./MoneyDisplay";
import { MovementIcon } from "./MovementIcon";
import { PAYMENT_METHOD_LABEL, TransactionForm } from "./TransactionForm";
import { comesFromRule, RECURRING_PILL, transactionTitle, type Transaction } from "./transaction";
import { derivedSource } from "./transactionSource";

function repeats(transaction: Transaction): string {
  if (!transaction.is_recurring || transaction.frequency === "once") return "No se repite";
  if (comesFromRule(transaction) && !transaction.recurring_rule_id) return "Ya no se repite";
  return frequencyLabel(transaction.frequency) ?? "Sí";
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <span className="text-sm text-text-muted">{label}</span>
      <div className="flex min-w-0 flex-wrap justify-end gap-2 text-right text-sm font-medium">
        {children}
      </div>
    </div>
  );
}

export function TransactionDetailView({
  transactionId,
  onDeleted,
  inlineEdit = false,
}: {
  transactionId: string;
  /** Replaces the return to that month's list. */
  onDeleted?: () => void;
  /** Already in a sheet: the form takes this view's place instead of stacking another. */
  inlineEdit?: boolean;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const moduleOff = useModuleOff();
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Under "transactions" so every save or delete elsewhere refreshes it too.
  const query = useQuery({
    queryKey: ["transactions", "detail", transactionId],
    queryFn: () => clientFetch<Transaction>(`/me/transactions/${transactionId}`),
  });

  const remove = useMutation({
    mutationFn: () => clientFetch(`/me/transactions/${transactionId}`, { method: "DELETE" }),
    onSuccess: async () => {
      const transaction = query.data;
      pushToast({ message: "Movimiento eliminado", type: "info" });
      // Before refetching: a sheet that waited for it would take the Escape
      // meant for what is under it.
      onDeleted?.();
      // Still mounted for a moment: refetching what was just deleted is a 404.
      await queryClient.invalidateQueries({
        queryKey: ["transactions"],
        predicate: ({ queryKey }) => queryKey[2] !== transactionId,
      });
      await queryClient.invalidateQueries({ queryKey: ["personal-finance"] });
      if (transaction && !onDeleted) {
        router.push(`/personal/finanzas?mes=${transaction.occurred_on.slice(0, 7)}`);
      }
    },
  });

  if (query.isLoading) {
    return <div className="h-40 animate-pulse rounded-[20px] bg-surface-sunken" />;
  }
  if (!query.data) {
    return query.error instanceof ApiError && query.error.status === 404 ? (
      <p className="text-sm text-text-muted">No encontramos este movimiento.</p>
    ) : (
      <LoadError onRetry={() => void query.refetch()} />
    );
  }

  const transaction = query.data;
  const derived = derivedSource(transaction.source);
  const sourceOff = moduleOff(derived?.module ?? null);
  const isIncome = transaction.kind === "income";

  const form = (
    <TransactionForm
      kind={transaction.kind}
      currency={transaction.currency}
      transaction={transaction}
      onDone={() => setEditing(false)}
    />
  );
  if (inlineEdit && editing) return form;

  return (
    <div className="@container">
      <div className="grid grid-cols-1 items-stretch gap-4 @3xl:grid-cols-2">
        <Card
          className="flex flex-col items-center justify-center gap-2 py-6 text-center"
          style={{ backgroundColor: `color-mix(in srgb, var(--${transaction.kind}) 9%, var(--surface))` }}
        >
          <span className="flex scale-150 justify-center pb-2">
            <MovementIcon
              description={transaction.name}
              category={transaction.categories[0]?.name ?? ""}
              categoryId={transaction.categories[0]?.id}
            />
          </span>
          <div className="flex flex-wrap justify-center gap-2">
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                isIncome ? "bg-income/15 text-income" : "bg-expense/15 text-expense"
              }`}
            >
              {isIncome ? "Ingreso" : "Gasto"}
            </span>
            {derived ? (
              <span className="rounded-full border border-brand px-2 py-0.5 text-xs font-semibold text-brand">
                {derived.pill}
              </span>
            ) : null}
            {comesFromRule(transaction) ? (
              <span className="rounded-full border border-brand px-2 py-0.5 text-xs font-semibold text-brand">
                {RECURRING_PILL}
              </span>
            ) : null}
          </div>
          <MoneyDisplay
            amountMinor={transaction.amount_minor}
            currency={transaction.currency}
            kind={transaction.kind}
            className="text-[min(2.5rem,11.5vw)] font-bold leading-tight"
          />
          <h1 className="text-lg font-semibold">{transactionTitle(transaction)}</h1>
          <span className="text-sm text-text-muted">
            {formatDayMonthYear(transaction.occurred_on)}
          </span>
        </Card>

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="flex flex-col divide-y divide-border">
            <DetailRow label="Categorías">
              {transaction.categories.map((category) => (
                <span
                  key={category.id}
                  className="rounded-full border border-border bg-surface-sunken px-2 py-0.5 text-xs font-semibold"
                >
                  {category.name}
                </span>
              ))}
            </DetailRow>
            <DetailRow label="Método de pago">
              {PAYMENT_METHOD_LABEL[transaction.payment_method as keyof typeof PAYMENT_METHOD_LABEL] ??
                transaction.payment_method}
            </DetailRow>
            <DetailRow label="Se repite">
              {repeats(transaction)}
            </DetailRow>
            {transaction.note ? (
              <DetailRow label="Nota">
                <span className="whitespace-pre-line">{transaction.note}</span>
              </DetailRow>
            ) : null}
          </Card>

          {derived ? (
            <Card className="flex flex-col gap-4">
              <p className="text-sm text-text-muted">{derived.explanation}</p>
              {sourceOff ? null : (
                <Link
                  href={derived.href}
                  className="flex min-h-11 items-center gap-1 text-sm font-semibold text-brand"
                >
                  {derived.linkLabel}
                  <IconChevronRight />
                </Link>
              )}
            </Card>
          ) : confirmingDelete ? (
            <Card className="flex flex-col gap-4">
              <p className="text-sm font-medium">¿Eliminar este movimiento? No se puede deshacer.</p>
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" variant="secondary" onClick={() => setConfirmingDelete(false)}>
                  No
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate()}
                >
                  Sí, eliminar
                </Button>
              </div>
            </Card>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="secondary" onClick={() => setEditing(true)}>
                Editar
              </Button>
              <Button type="button" variant="danger" onClick={() => setConfirmingDelete(true)}>
                Eliminar
              </Button>
            </div>
          )}

        </div>
      </div>

      <Sheet
        open={editing}
        onClose={() => setEditing(false)}
        title={isIncome ? "Editar ingreso" : "Editar gasto"}
      >
        {form}
      </Sheet>
    </div>
  );
}

"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { formatMoney } from "@/lib/money";
import { pushToast } from "@/lib/toast";

import { BudgetRow, type BudgetLine } from "./BudgetRow";
import { Panel } from "./Panel";
import { overviewKey, PERSONAL_FINANCE_KEY, type FinanceOverview } from "./useFinanceOverview";

function useSetLimit(month: string) {
  const queryClient = useQueryClient();
  const key = overviewKey(month);

  // Only the limit changes ahead of the server. What was spent, and whether it
  // is too much, are the server's to say.
  function show(categoryId: string, limit: number | null) {
    queryClient.setQueryData<FinanceOverview>(
      key,
      (overview) =>
        overview && {
          ...overview,
          budgets: overview.budgets.map((line) =>
            line.category_id === categoryId ? { ...line, limit_minor: limit } : line,
          ),
        },
    );
  }

  return useMutation({
    mutationFn: ({ line, amount }: { line: BudgetLine; amount: number }) =>
      amount === 0
        ? clientFetch(`/me/hub/budgets/${line.category_id}`, { method: "DELETE" })
        : clientFetch(`/me/hub/budgets/${line.category_id}`, {
            method: "PUT",
            body: JSON.stringify({ amount_minor: amount }),
          }),
    onMutate: ({ line, amount }) => {
      void queryClient.cancelQueries({ queryKey: key });
      show(line.category_id, amount === 0 ? null : amount);
    },
    onError: (error, { line }) => {
      show(line.category_id, line.limit_minor);
      // clientFetch only announces failures the server answered.
      if (!(error instanceof ApiError)) {
        pushToast({
          message: `No se guardó el límite de ${line.name}. Revisa tu conexión.`,
          type: "danger",
        });
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: PERSONAL_FINANCE_KEY }),
  });
}

export function BudgetsCard({
  overview,
  month,
  error,
  onRetry,
}: {
  overview: FinanceOverview | undefined;
  month: string;
  error?: boolean;
  onRetry?: () => void;
}) {
  const setLimit = useSetLimit(month);
  const [adding, setAdding] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);

  const lines = overview?.budgets ?? [];
  const isIdle = (line: BudgetLine) => line.limit_minor === null && line.spent_minor === 0;
  const shown = lines.filter((line) => !isIdle(line));
  const idle = lines.filter(isIdle);
  const draft = idle.find((line) => line.category_id === draftId);

  return (
    <Panel
      title="Presupuestos del mes"
      loading={!overview}
      error={error && !overview}
      onRetry={onRetry}
      minHeight="13rem"
      action={
        idle.length > 0 ? (
          <button
            type="button"
            aria-expanded={adding}
            onClick={() => setAdding((open) => !open)}
            className="hub-press min-h-[36px] rounded-full bg-brand-tint px-3 text-[0.8125rem] font-semibold text-brand"
          >
            Agregar presupuesto
          </button>
        ) : null
      }
    >
      {overview ? (
        <>
          {adding ? (
            <div role="group" aria-label="Elige una categoría" className="hub-enter-fast flex flex-wrap gap-1.5">
              {idle.map((line) => (
                <button
                  key={line.category_id}
                  type="button"
                  onClick={() => {
                    setDraftId(line.category_id);
                    setAdding(false);
                  }}
                  className="hub-press min-h-[36px] max-w-full truncate rounded-full border border-border bg-surface-sunken px-3 text-[0.8125rem] font-medium"
                >
                  {line.name}
                </button>
              ))}
            </div>
          ) : null}
          {shown.length === 0 && !draft ? (
            <p className="flex flex-1 items-center justify-center text-center text-sm text-text-muted">
              Ponle un límite mensual a una categoría y verás aquí cuánto llevas.
            </p>
          ) : (
            <ul className="grid gap-x-6 gap-y-2 lg:grid-cols-2">
              {draft ? (
                <BudgetRow
                  key={`draft-${draft.category_id}`}
                  line={draft}
                  currency={overview.currency}
                  startEditing
                  onLimit={(amount) => setLimit.mutate({ line: draft, amount })}
                  onClose={() => setDraftId(null)}
                />
              ) : null}
              {shown.map((line) => (
                <BudgetRow
                  key={line.category_id}
                  line={line}
                  currency={overview.currency}
                  onLimit={(amount) => setLimit.mutate({ line, amount })}
                />
              ))}
            </ul>
          )}
          {overview.uncategorized_card_minor > 0 ? (
            <p className="tabular text-xs text-text-muted">
              {formatMoney(overview.uncategorized_card_minor, overview.currency)} en compras con
              tarjeta sin categoría
            </p>
          ) : null}
        </>
      ) : null}
    </Panel>
  );
}

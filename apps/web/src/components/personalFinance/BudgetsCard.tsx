"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";

import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { formatMoney } from "@/lib/money";
import { pushToast } from "@/lib/toast";
import { useMediaQuery } from "@/lib/useMediaQuery";

import { BudgetRow, isNear, type BudgetLine } from "./BudgetRow";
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

/** How many rows a phone shows before "Ver los N presupuestos". */
const ON_A_PHONE = 3;

/** "1 superado · 2 cerca", or nothing when all is well. */
function attention(lines: BudgetLine[]): string {
  const exceeded = lines.filter((line) => line.exceeded).length;
  const near = lines.filter(isNear).length;
  return [
    exceeded > 0 ? `${exceeded} ${exceeded === 1 ? "superado" : "superados"}` : null,
    near > 0 ? `${near} cerca` : null,
  ]
    .filter(Boolean)
    .join(" · ");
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
  const [expanded, setExpanded] = useState(false);
  const wide = useMediaQuery("(min-width: 768px)", true);
  const listId = useId();

  const lines = overview?.budgets ?? [];
  const isIdle = (line: BudgetLine) => line.limit_minor === null && line.spent_minor === 0;
  // The most used first; what has no limit goes last, in the server's order.
  const active = lines
    .filter((line) => !isIdle(line))
    .sort((a, b) => (b.used_bp ?? -1) - (a.used_bp ?? -1));
  const shown = wide || expanded ? active : active.slice(0, ON_A_PHONE);
  const limited = active.filter((line) => line.limit_minor !== null).length;
  const unlimited = active.length - limited;
  const idle = lines.filter(isIdle);
  const draft = idle.find((line) => line.category_id === draftId);

  return (
    <Panel
      id="presupuestos"
      tour="budgets.limits"
      title="Presupuestos"
      note={attention(active)}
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
            aria-label="Agregar presupuesto"
            className="hub-press min-h-[44px] rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand"
          >
            {wide ? "Agregar presupuesto" : "Agregar"}
          </button>
        ) : null
      }
    >
      {overview ? (
        <>
          {adding ? (
            <div role="group" aria-label="Elige una categoría" className="hub-enter-fast flex flex-wrap gap-2">
              {idle.map((line) => (
                <button
                  key={line.category_id}
                  type="button"
                  onClick={() => {
                    setDraftId(line.category_id);
                    setAdding(false);
                  }}
                  className="hub-press min-h-[44px] max-w-full truncate rounded-full border border-border bg-surface-sunken px-4 text-sm font-medium"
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
            <ul id={listId} className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-3">
              {draft ? (
                <BudgetRow
                  key={`draft-${draft.category_id}`}
                  line={draft}
                  currency={overview.currency}
                  startEditing
                  onLimit={(amount) => {
                    setLimit.mutate({ line: draft, amount });
                    // It starts with little used, so among the last ones.
                    setExpanded(true);
                  }}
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
          {!wide && active.length > ON_A_PHONE ? (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={listId}
              onClick={() => setExpanded((all) => !all)}
              className="hub-press -my-2 min-h-[44px] text-sm font-semibold text-brand"
            >
              {expanded
                ? "Ver menos"
                : limited > ON_A_PHONE
                  ? `Ver los ${limited} presupuestos`
                  : `Ver ${unlimited} sin límite`}
            </button>
          ) : null}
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

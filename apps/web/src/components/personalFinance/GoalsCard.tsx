"use client";

import Link from "next/link";

import { formatMoney } from "@/lib/money";

import { Panel } from "./Panel";
import { openGoals, useGoals } from "./useGoals";

const FIRST = 3;

export function GoalsCard() {
  const goals = useGoals();
  const open = openGoals(goals.data);

  return (
    <Panel
      title="Metas de ahorro"
      loading={goals.isPending}
      error={goals.isError && !goals.data}
      onRetry={() => void goals.refetch()}
      minHeight="13rem"
      action={
        <Link
          href="/finanzas?tab=savings"
          className="hub-press flex min-h-[32px] items-center text-sm font-semibold text-brand"
        >
          Ver todas
        </Link>
      }
    >
      {open.length === 0 ? (
        <p className="flex flex-1 items-center justify-center text-center text-sm text-text-muted">
          Crea una meta y verás aquí cuánto llevas.
        </p>
      ) : (
        <ul aria-label="Metas de ahorro" className="-mx-2 flex flex-col gap-1">
          {open.slice(0, FIRST).map((goal) => {
            // Reported by the API as a ratio; the bar caps at full.
            const percent = Math.round(goal.progress * 100);
            return (
              <li key={goal.id}>
                <Link
                  href={`/finanzas/ahorros/${goal.id}`}
                  className="hub-row hub-press flex flex-col gap-1.5 rounded-xl px-2 py-1.5"
                >
                  <span className="flex items-baseline gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate font-medium">{goal.name}</span>
                    <span className="tabular flex-none font-semibold">
                      {formatMoney(goal.balance_minor, goal.currency)}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="block h-1.5 overflow-hidden rounded-full bg-surface-sunken"
                  >
                    <span
                      className="block h-full rounded-full bg-savings"
                      style={{ width: `${Math.min(percent, 100)}%` }}
                    />
                  </span>
                  <span className="tabular text-xs text-text-muted">
                    {percent}% de {formatMoney(goal.target_amount_minor, goal.currency)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

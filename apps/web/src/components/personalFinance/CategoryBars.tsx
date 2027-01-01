"use client";

import { useId, useState } from "react";

import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { formatMoney } from "@/lib/money";

import { Panel } from "./Panel";
import type { FinanceOverview } from "./useFinanceOverview";

/** How many before "Ver las N categorías". */
const FIRST = 4;

const percent = new Intl.NumberFormat("es-CO", { style: "percent", maximumFractionDigits: 1 });

/** In the server's order: the largest first, and what it grouped at the end. */
export function CategoryList({
  label,
  categories,
  currency,
}: {
  label: string;
  categories: FinanceOverview["categories"];
  currency: string;
}) {
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <ul id={listId} aria-label={label} className="flex flex-col gap-4">
        {(expanded ? categories : categories.slice(0, FIRST)).map((category) => (
          <li key={category.category_id ?? "others"} className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center justify-end gap-x-2 text-sm">
              <CategoryIcon
                id={category.category_id}
                name={category.name}
                className="flex-none text-lg text-text-muted"
              />
              <span className="min-w-0 flex-1 truncate font-medium">{category.name}</span>
              <span className="tabular flex-none whitespace-nowrap font-semibold">
                {formatMoney(category.amount_minor, currency)}
              </span>
              <span className="tabular min-w-12 flex-none whitespace-nowrap text-right text-xs text-text-muted">
                {percent.format(category.share_bp / 10_000)}
              </span>
            </div>
            <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-surface-sunken">
              <div
                data-bar=""
                className="h-full rounded-full bg-brand"
                style={{ width: `${category.share_bp / 100}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
      {categories.length > FIRST ? (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded((all) => !all)}
          className="hub-press -my-2 min-h-[44px] text-sm font-semibold text-brand"
        >
          {expanded ? "Ver menos" : `Ver las ${categories.length} categorías`}
        </button>
      ) : null}
    </>
  );
}

export function CategoryRanking({ overview }: { overview: FinanceOverview }) {
  const { categories, currency } = overview;
  if (categories.length === 0) {
    return (
      <p className="flex flex-1 items-center justify-center text-sm text-text-muted">
        Sin gastos este mes
      </p>
    );
  }
  return (
    <CategoryList label="Gastos por categoría" categories={categories} currency={currency} />
  );
}

export function CategoryBars({
  overview,
  error,
  onRetry,
}: {
  overview: FinanceOverview | undefined;
  error?: boolean;
  onRetry?: () => void;
}) {
  return (
    <Panel
      title="Gastos por categoría"
      note={overview && formatMoney(overview.summary.expenses_minor, overview.currency)}
      loading={!overview}
      error={error && !overview}
      onRetry={onRetry}
      minHeight="17rem"
    >
      {overview ? <CategoryRanking overview={overview} /> : null}
    </Panel>
  );
}

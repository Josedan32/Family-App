"use client";

import { useSearchParams } from "next/navigation";
import { useRef } from "react";

import { MonthStepper } from "@/components/ui/MonthStepper";
import { Sheet } from "@/components/ui/Sheet";
import { isMonth } from "@/lib/months";
import { addressWith, useEntryPanel } from "@/lib/urlPanel";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { useViewMode } from "@/lib/viewMode";

import { BudgetsCard } from "./BudgetsCard";
import { CategoryBars } from "./CategoryBars";
import { KpiRow } from "./KpiRow";
import { MonthlyTrend } from "./MonthlyTrend";
import { MovementsPanel, RecentMovements } from "./MovementsPanel";
import { Panel } from "./Panel";
import { QuickEntry } from "./QuickEntry";
import { SpendingCard } from "./SpendingCard";
import { useFinanceOverview } from "./useFinanceOverview";

export function FinanceDashboard({
  thisMonth,
  currency,
}: {
  /** Where the household lives, so the server and the browser agree on it. */
  thisMonth: string;
  currency: string;
}) {
  const asked = useSearchParams().get("mes");
  const month = isMonth(asked) ? asked : thisMonth;
  const wide = useMediaQuery("(min-width: 768px)", true);
  const asTable = useViewMode() === "table";
  const entry = useEntryPanel();
  const form = useRef<HTMLDivElement>(null);

  const overview = useFinanceOverview(month);
  const panel = {
    overview: overview.data,
    error: overview.isError,
    onRetry: () => void overview.refetch(),
  };

  const quickEntry = (
    <QuickEntry
      month={month}
      currency={currency}
      usage={overview.data?.category_usage ?? []}
      inSheet={!wide}
      onSaved={entry.hide}
    />
  );
  const summary =
    overview.isError && !overview.data ? (
      <Panel title="Resumen" error onRetry={panel.onRetry} />
    ) : (
      <KpiRow overview={overview.data} />
    );

  return (
    <>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="flex-none text-[1.75rem] font-bold leading-9 tracking-tight">Finanzas</h1>
          <div className="max-w-full grow sm:w-80 sm:grow-0">
            {/* The browser's own history: a router navigation would wait for the server. */}
            <MonthStepper
              value={month}
              onChange={(mes) => window.history.replaceState(null, "", addressWith({ mes }))}
            />
          </div>
        </div>

        {wide ? (
          <div
            className={`hub-dense grid items-start gap-4 md:grid-cols-[280px_minmax(0,1fr)] xl:items-stretch ${
              asTable ? "" : "xl:grid-cols-[280px_minmax(0,1fr)_320px]"
            }`}
          >
            <div ref={form} className="hub-card p-4">
              {quickEntry}
            </div>

            <div className="flex min-w-0 flex-col gap-4">
              {summary}
              <div className="grid gap-4 lg:grid-cols-2 min-[87.5rem]:grid-cols-[1.3fr_1fr]">
                <CategoryBars {...panel} />
                <MonthlyTrend {...panel} />
              </div>
              <BudgetsCard {...panel} month={month} />
            </div>

            {/* As cards, from xl it takes its height from its neighbours and scrolls
                inside. A table does not fit there: it goes below, at full width. */}
            <div
              className={`min-w-0 md:col-span-2 ${
                asTable ? "xl:col-span-2" : "xl:relative xl:col-span-1 xl:min-h-[32rem]"
              }`}
            >
              <MovementsPanel
                month={month}
                className={
                  asTable ? "md:max-h-[36rem]" : "md:max-xl:max-h-[36rem] xl:absolute xl:inset-0"
                }
                onAdd={() => form.current?.querySelector("input")?.focus()}
              />
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 flex-col gap-4">
            {summary}
            <BudgetsCard {...panel} month={month} />
            <RecentMovements month={month} onAdd={entry.show} />
            <SpendingCard {...panel} />
          </div>
        )}
      </div>

      {wide ? null : (
        <Sheet animated open={entry.open} onClose={entry.hide} title="Registrar">
          {quickEntry}
        </Sheet>
      )}
    </>
  );
}

"use client";

import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";

import { IconPlus } from "@/components/ui/Icons";
import { MonthStepper } from "@/components/ui/MonthStepper";
import { Sheet } from "@/components/ui/Sheet";
import { isMonth } from "@/lib/months";
import { addressWith } from "@/lib/urlPanel";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { useViewMode } from "@/lib/viewMode";

import { BudgetsCard } from "./BudgetsCard";
import { CategoryDonut } from "./CategoryDonut";
import { KpiRow } from "./KpiRow";
import { MonthlyTrend } from "./MonthlyTrend";
import { MovementsPanel, RecentMovements } from "./MovementsPanel";
import { Panel } from "./Panel";
import { QuickEntry } from "./QuickEntry";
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
  const [entryOpen, setEntryOpen] = useState(false);
  const entry = useRef<HTMLDivElement>(null);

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
      onSaved={() => setEntryOpen(false)}
    />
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

        <div className={`hub-dense grid items-start gap-4 md:grid-cols-[280px_minmax(0,1fr)] xl:items-stretch ${
            asTable ? "" : "xl:grid-cols-[280px_minmax(0,1fr)_320px]"
          }`}
        >
          <div ref={entry} className="hub-card hidden p-4 md:block xl:py-3">
            {wide ? quickEntry : null}
          </div>

          <div className="flex min-w-0 flex-col gap-4 xl:gap-3">
            {overview.isError && !overview.data ? (
              <Panel title="Resumen" error onRetry={panel.onRetry} />
            ) : (
              <KpiRow overview={overview.data} />
            )}
            <div className="grid gap-4 lg:grid-cols-2 xl:gap-3 min-[87.5rem]:grid-cols-[1.3fr_1fr]">
              <CategoryDonut {...panel} />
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
            {wide ? (
              <MovementsPanel
                month={month}
                className={
                  asTable ? "md:max-h-[36rem]" : "md:max-xl:max-h-[36rem] xl:absolute xl:inset-0"
                }
                onAdd={() => entry.current?.querySelector("input")?.focus()}
              />
            ) : (
              <RecentMovements month={month} onAdd={() => setEntryOpen(true)} />
            )}
          </div>
        </div>
      </div>

      {wide ? null : (
        <>
          <button
            type="button"
            aria-label="Registrar movimiento"
            onClick={() => setEntryOpen(true)}
            className="hub-press fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] right-4 z-10 flex h-14 w-14 items-center justify-center rounded-full bg-brand text-2xl text-brand-contrast shadow-lg"
          >
            <IconPlus />
          </button>
          <Sheet
            animated
            open={entryOpen}
            onClose={() => setEntryOpen(false)}
            title="Registrar"
          >
            {quickEntry}
          </Sheet>
        </>
      )}
    </>
  );
}

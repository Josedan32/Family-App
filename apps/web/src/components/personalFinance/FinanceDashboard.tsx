"use client";

import { useState } from "react";

import { useModuleOff } from "@/components/layout/ModulesProvider";
import { IconPlus } from "@/components/ui/Icons";
import { Sheet } from "@/components/ui/Sheet";
import { useEntryPanel } from "@/lib/urlPanel";
import { useMediaQuery } from "@/lib/useMediaQuery";

import { CategoryBars } from "./CategoryBars";
import { GoalsCard } from "./GoalsCard";
import { KpiRow } from "./KpiRow";
import { MonthlyTrend } from "./MonthlyTrend";
import { MovementsPanel, RecentMovements } from "./MovementsPanel";
import { PageTitle } from "./PageTitle";
import { Panel } from "./Panel";
import { PaySheets } from "./PaySheets";
import { QuickActions, type QuickAction } from "./QuickActions";
import { QuickEntry, type Kind } from "./QuickEntry";
import { SpendingCard } from "./SpendingCard";
import { UpcomingCard } from "./UpcomingCard";
import { useFinanceOverview } from "./useFinanceOverview";
import { useViewedMonth } from "./useViewedMonth";

export function FinanceDashboard({
  thisMonth,
  currency,
}: {
  /** Where the household lives, so the server and the browser agree on it. */
  thisMonth: string;
  currency: string;
}) {
  const [month, setMonth] = useViewedMonth(thisMonth);
  const wide = useMediaQuery("(min-width: 768px)", true);
  const entry = useEntryPanel();
  const [kind, setKind] = useState<Kind>("expense");
  const [paying, setPaying] = useState<"savings" | "card" | null>(null);

  const savings = !useModuleOff()("savings");

  const overview = useFinanceOverview(month);
  const panel = {
    overview: overview.data,
    error: overview.isError,
    onRetry: () => void overview.refetch(),
  };

  const record = (next: Kind) => {
    setKind(next);
    entry.show();
  };
  const pick = (action: QuickAction) =>
    action === "expense" || action === "income" ? record(action) : setPaying(action);
  const actions = <QuickActions onPick={pick} />;
  const summary =
    overview.isError && !overview.data ? (
      <div className="flex flex-col gap-4">
        <Panel title="Resumen" error onRetry={panel.onRetry} />
        {actions}
      </div>
    ) : (
      <KpiRow overview={overview.data} actions={actions} />
    );
  return (
    <>
      <div className={`hub-dense flex flex-col gap-4 ${wide ? "xl:h-full" : ""}`}>
        <PageTitle
          title="Finanzas"
          month={month}
          onMonth={setMonth}
          action={
            wide ? (
              <button
                type="button"
                data-tour="finances.record"
                onClick={() => record("expense")}
                className="hub-press hidden min-h-[44px] flex-none items-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-brand-contrast md:flex"
              >
                <IconPlus />
                Nuevo movimiento
              </button>
            ) : null
          }
        />

        {wide ? (
          <div className="grid gap-4 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1fr)_22.5rem]">
            {/* On a short screen this column scrolls by itself: nothing is cut. */}
            <div className="xl:scroll-area flex min-w-0 flex-col gap-4 xl:-m-1 xl:min-h-0 xl:overflow-y-auto xl:p-1">
              {summary}
              <div className={`grid gap-4 ${savings ? "lg:grid-cols-2" : ""}`}>
                <UpcomingCard />
                {savings ? <GoalsCard /> : null}
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <CategoryBars {...panel} />
                <MonthlyTrend {...panel} />
              </div>
            </div>

            <div className="min-w-0 xl:relative xl:min-h-[24rem]">
              <MovementsPanel
                month={month}
                className="md:max-xl:max-h-[36rem] xl:absolute xl:inset-0"
                onAdd={() => record("expense")}
              />
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 flex-col gap-4">
            {summary}
            <UpcomingCard />
            {savings ? <GoalsCard /> : null}
            <RecentMovements month={month} onAdd={() => record("expense")} />
            <SpendingCard {...panel} />
          </div>
        )}
      </div>

      {/* Outside every card: a card with a size container would trap them. */}
      <Sheet animated side open={entry.open} onClose={entry.hide} title="Nuevo movimiento">
        <QuickEntry
          month={month}
          currency={currency}
          usage={overview.data?.category_usage ?? []}
          initialKind={kind}
          onSaved={() => {
            setKind("expense");
            entry.hide();
          }}
        />
      </Sheet>
      <PaySheets open={paying} onClose={() => setPaying(null)} />
    </>
  );
}

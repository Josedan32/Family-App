"use client";

import { useId, useState } from "react";

import { Tabs, tabId } from "@/components/ui/Tabs";

import { CategoryRanking } from "./CategoryBars";
import { TrendChart, TrendViews, type TrendView } from "./MonthlyTrend";
import { Panel } from "./Panel";
import type { FinanceOverview } from "./useFinanceOverview";

const TABS = [
  { id: "categories", label: "Categorías" },
  { id: "months", label: "6 meses" },
] as const;

/** On a phone, the two spending panels of a wide screen share one card. */
export function SpendingCard({
  overview,
  error,
  onRetry,
}: {
  overview: FinanceOverview | undefined;
  error?: boolean;
  onRetry?: () => void;
}) {
  const panelId = useId();
  const [tab, setTab] = useState<string>("categories");
  const [view, setView] = useState<TrendView>("expenses");
  return (
    <Panel
      title="En qué se fue"
      loading={!overview}
      error={error && !overview}
      onRetry={onRetry}
      minHeight="22rem"
    >
      {overview ? (
        <>
          <Tabs tabs={TABS} active={tab} onChange={setTab} panelId={panelId} />
          <div
            id={panelId}
            role="tabpanel"
            aria-labelledby={tabId(panelId, tab)}
            className="flex flex-1 flex-col gap-4"
          >
            {tab === "categories" ? (
              <CategoryRanking overview={overview} />
            ) : (
              <>
                <TrendViews view={view} onChange={setView} />
                <TrendChart overview={overview} view={view} />
              </>
            )}
          </div>
        </>
      ) : null}
    </Panel>
  );
}

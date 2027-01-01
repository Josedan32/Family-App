"use client";

import { useState } from "react";

import { CategoryManager } from "@/components/finance/CategoryManager";
import { IconTag } from "@/components/ui/Icons";
import { Sheet } from "@/components/ui/Sheet";

import { BudgetsCard } from "./BudgetsCard";
import { PageTitle } from "./PageTitle";
import { useFinanceOverview } from "./useFinanceOverview";
import { useViewedMonth } from "./useViewedMonth";

export function BudgetsView({ thisMonth }: { thisMonth: string }) {
  const [month, setMonth] = useViewedMonth(thisMonth);
  const overview = useFinanceOverview(month);
  const [managing, setManaging] = useState(false);
  return (
    <div className="hub-dense flex flex-col gap-4">
      <PageTitle
        title="Presupuestos"
        month={month}
        onMonth={setMonth}
        action={
          <button
            type="button"
            data-tour="budgets.categories"
            onClick={() => setManaging(true)}
            className="hub-press flex min-h-[44px] flex-none items-center gap-2 rounded-xl border border-border bg-surface px-4 text-sm font-semibold"
          >
            <IconTag />
            Categorías
          </button>
        }
      />
      <BudgetsCard
        overview={overview.data}
        error={overview.isError}
        onRetry={() => void overview.refetch()}
        month={month}
      />
      <Sheet animated side open={managing} onClose={() => setManaging(false)} title="Categorías">
        <CategoryManager />
      </Sheet>
    </div>
  );
}

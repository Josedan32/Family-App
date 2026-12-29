import type { FinanceOverview } from "@/components/personalFinance/useFinanceOverview";

/** A month with movement, for the personal finance component tests. */
export function financeOverview(over: Partial<FinanceOverview> = {}): FinanceOverview {
  return {
    period: "2026-09",
    currency: "COP",
    summary: {
      period: "2026-09", currency: "COP", income_minor: 5_000_000, expenses_minor: 1_000_000,
      saved_minor: 300_000, debt_payments_minor: 200_000, remaining_minor: 3_500_000,
      status: "healthy",
    },
    categories: [
      { category_id: "c1", name: "Comida", amount_minor: 750_000, share_bp: 7_500 },
      { category_id: null, name: "Otras", amount_minor: 250_000, share_bp: 2_500 },
    ],
    months: ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"].map(
      (period, i) => ({
        period, income_minor: 4_000_001 + i, expenses_minor: 600_001 + i,
        savings_balance_minor: 90_001 + i,
      }),
    ),
    budgets: [],
    uncategorized_card_minor: 0,
    category_usage: [],
    ...over,
  };
}

import { useQuery } from "@tanstack/react-query";

import { clientFetch } from "@/lib/api/client";
import type { components } from "@/lib/api/generated/schema";

export type FinanceOverview = components["schemas"]["FinanceOverviewResponse"];

/** Invalidate this prefix after anything that moves money. */
export const PERSONAL_FINANCE_KEY = ["personal-finance"] as const;

export function overviewKey(month: string) {
  return [...PERSONAL_FINANCE_KEY, "overview", month] as const;
}

export function useFinanceOverview(month: string) {
  return useQuery({
    queryKey: overviewKey(month),
    queryFn: () => clientFetch<FinanceOverview>(`/me/hub/finance-overview?period=${month}`),
  });
}

import { useQuery } from "@tanstack/react-query";

import { clientFetch } from "@/lib/api/client";
import type { components } from "@/lib/api/generated/schema";

import { PERSONAL_FINANCE_KEY } from "./useFinanceOverview";

export type Upcoming = components["schemas"]["UpcomingResponse"];
export type UpcomingItem = components["schemas"]["UpcomingItemResponse"];

/** Under the personal finance prefix, so whatever moves money refreshes it. */
export function useUpcoming() {
  return useQuery({
    queryKey: [...PERSONAL_FINANCE_KEY, "upcoming"],
    queryFn: () => clientFetch<Upcoming>("/me/hub/upcoming"),
  });
}

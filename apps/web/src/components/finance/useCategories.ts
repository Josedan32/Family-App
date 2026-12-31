import { useQuery } from "@tanstack/react-query";

import { clientFetch } from "@/lib/api/client";
import type { components } from "@/lib/api/generated/schema";

export type ManagedCategory = components["schemas"]["CategoryResponse"];

/** Every live category of the household, of both kinds. */
export function useAllCategories() {
  return useQuery({
    queryKey: ["categories", "all"],
    // Read in the background for the icons; where the list is shown, it says it failed.
    queryFn: () => clientFetch<ManagedCategory[]>("/categories", undefined, { quiet: true }),
  });
}

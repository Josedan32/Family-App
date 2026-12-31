import { useQuery } from "@tanstack/react-query";

import { clientFetch } from "@/lib/api/client";
import type { components } from "@/lib/api/generated/schema";
import { RECURRING_RULES_KEY } from "@/lib/recurring";

export type RecurringRule = components["schemas"]["RecurringRuleResponse"];

export function useRecurringRules() {
  return useQuery({
    queryKey: RECURRING_RULES_KEY,
    queryFn: () => clientFetch<RecurringRule[]>("/me/recurring-rules"),
  });
}

export function ruleTitle(rule: RecurringRule): string {
  return rule.name || rule.categories.map((c) => c.name).join(" · ");
}

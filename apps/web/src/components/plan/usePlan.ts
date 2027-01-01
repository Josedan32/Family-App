import { useQuery, type QueryClient } from "@tanstack/react-query";

import { PERSONAL_FINANCE_KEY } from "@/components/personalFinance/useFinanceOverview";
import { clientFetch } from "@/lib/api/client";
import type { components } from "@/lib/api/generated/schema";
import { RECURRING_RULES_KEY } from "@/lib/recurring";
import { pushToast } from "@/lib/toast";

type Schemas = components["schemas"];
export type MonthPlan = Schemas["MonthPlanResponse"];
export type PlanSection = Schemas["PlanSectionResponse"];
export type PlanLine = Schemas["PlanLineResponse"];
export type PlanMovement = Schemas["PlanMovementResponse"];
export type Subcategory = Schemas["SubcategoryResponse"];
export type SectionKind = PlanSection["kind"];

/** Under the finance prefix: what moves money anywhere refreshes it too. */
const PLAN_KEY = [...PERSONAL_FINANCE_KEY, "plan"] as const;
const SUBCATEGORIES_KEY = [...PLAN_KEY, "subcategories"] as const;

export function usePlan(month: string, enabled = true) {
  return useQuery({
    queryKey: [...PLAN_KEY, month],
    queryFn: () => clientFetch<MonthPlan>(`/me/hub/plan?period=${month}`),
    enabled,
  });
}

export function useSubcategories(enabled = true) {
  return useQuery({
    queryKey: SUBCATEGORIES_KEY,
    queryFn: () => clientFetch<Subcategory[]>("/me/hub/plan/subcategories"),
    enabled,
  });
}

/** After anything done from the plan: it shows the other modules' money too. */
export function refreshMoney(queryClient: QueryClient) {
  for (const queryKey of [
    PERSONAL_FINANCE_KEY,
    ["transactions"],
    RECURRING_RULES_KEY,
    ["debts"],
    ["debt-detail"],
    ["credit-cards"],
    ["credit-card"],
    ["savings-goals"],
    ["savings-entries"],
  ]) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

/** Says it was saved, and takes it back with one touch. */
export function toastWithUndo(queryClient: QueryClient, message: string, path: string) {
  pushToast({
    message,
    type: "success",
    action: {
      label: "Deshacer",
      run: () =>
        void clientFetch(path, { method: "DELETE" })
          .then(() => pushToast({ message: "Deshecho" }))
          .catch(() => undefined)
          .finally(() => refreshMoney(queryClient)),
    },
  });
}

/** Where a movement with this category goes by itself. The server decides, with
 *  the same rule (services/plan_month.py): this only says it before saving. */
export function suggestedLine(
  sections: readonly PlanSection[],
  kind: "income" | "expense",
  categoryId: string,
  subcategoryId: string | null,
): PlanLine | null {
  const fitting = linesFor(sections, kind);
  const exact = fitting.filter(
    ({ line }) => subcategoryId !== null && line.subcategory?.id === subcategoryId,
  );
  const wide = fitting.filter(
    ({ line, section }) =>
      section.kind !== "bill" && !line.subcategory && line.category?.id === categoryId,
  );
  const found = exact.length > 0 ? exact : wide;
  return found.length === 1 ? found[0].line : null;
}

/** The lines a movement can be put in. */
export function linesFor(sections: readonly PlanSection[], kind: "income" | "expense") {
  return sections
    .filter((section) =>
      kind === "income" ? section.kind === "income" : ["bill", "spend"].includes(section.kind),
    )
    .flatMap((section) => section.lines.map((line) => ({ line, section })))
    .filter(({ line }) => line.source === "plan" && !line.is_reserved);
}

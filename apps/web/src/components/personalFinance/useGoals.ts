import { useQuery } from "@tanstack/react-query";

import type { Goal } from "@/components/finance/GoalCard";
import { clientFetch } from "@/lib/api/client";

export function useGoals() {
  return useQuery({
    queryKey: ["savings-goals"],
    queryFn: () => clientFetch<Goal[]>("/me/savings-goals"),
  });
}

/** A goal whose money was spent takes no more of it. */
export function openGoals(goals: Goal[] | undefined): Goal[] {
  return Array.isArray(goals) ? goals.filter((goal) => goal.state !== "usada") : [];
}

"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { LoadError } from "@/components/ui/LoadError";
import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

import { GoalCard, type Goal } from "./GoalCard";
import { GoalDetail } from "./GoalDetail";

/** A savings goal's own page: its progress on top, deposits and actions below. */
export function GoalDetailPage({ goalId }: { goalId: string }) {
  const router = useRouter();
  // Under "savings-goals" so every deposit, withdrawal or "usada" refreshes it.
  const goal = useQuery({
    queryKey: ["savings-goals", goalId],
    queryFn: () => clientFetch<Goal>(`/me/savings-goals/${goalId}`),
  });

  if (goal.isLoading) {
    return <div className="h-48 animate-pulse rounded-[20px] bg-surface-sunken" />;
  }
  if (!goal.data) {
    return goal.error instanceof ApiError && goal.error.status === 404 ? (
      <p className="text-sm text-text-muted">No encontramos esta meta.</p>
    ) : (
      <LoadError onRetry={() => void goal.refetch()} />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <GoalCard goal={goal.data} titleAs="h1" />
      <GoalDetail
        goal={goal.data}
        activityOpen
        onDeleted={() => router.push("/finanzas?tab=savings")}
      />
    </div>
  );
}

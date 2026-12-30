import { ApiError } from "@/lib/api/errors";
import { pageFetch } from "@/lib/api/server";

export interface PeriodMember {
  member_id: string;
  display_name: string;
  pledged_minor: number;
  contributed_minor: number;
  missing_minor: number;
}

export interface CurrentPeriod {
  id: string;
  /** First day of its month, which may not be the current one. */
  period_month: string;
  status: string;
  goal_amount_minor: number;
  collected_minor: number;
  progress: number;
  currency: string;
  members: PeriodMember[];
}

/** The open contribution period, or `null` when there is none. */
export async function currentPeriod(): Promise<CurrentPeriod | null> {
  try {
    return await pageFetch<CurrentPeriod>("/contribution-periods/current");
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

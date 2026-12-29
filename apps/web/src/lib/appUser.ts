import { redirect } from "next/navigation";

import type { CurrentUser } from "@/components/layout/types";
import { ApiError } from "@/lib/api/errors";
import { apiFetch } from "@/lib/api/server";

/**
 * A 404 here means no active membership: the account registered but never
 * created or joined a household, or was removed from one. Any other failure
 * is left for the page to report.
 */
async function belongsToHousehold(): Promise<boolean> {
  try {
    await apiFetch("/households/current");
    return true;
  } catch (error) {
    return !(error instanceof ApiError && error.status === 404);
  }
}

/** The signed-in member, or a redirect to wherever they must go first. */
export async function requireAppUser(): Promise<CurrentUser> {
  const [user, inHousehold] = await Promise.all([
    apiFetch<CurrentUser>("/auth/me").catch(() => null),
    belongsToHousehold(),
  ]);
  if (!user) redirect("/login");
  if (!inHousehold) redirect("/onboarding/hogar");
  return user;
}

import { redirect } from "next/navigation";

import type { CurrentUser } from "@/components/layout/types";
import { ApiError } from "@/lib/api/errors";
import { apiFetch, pageFetch } from "@/lib/api/server";
import { WELCOME_HREF } from "@/lib/tour/welcome";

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

/**
 * The signed-in member, or a redirect to wherever they must go first. An API
 * that fails to answer is an error to show, not a reason to sign anyone out.
 */
export async function requireMember(): Promise<CurrentUser> {
  const [user, inHousehold] = await Promise.all([
    pageFetch<CurrentUser>("/auth/me"),
    belongsToHousehold(),
  ]);
  if (!inHousehold) redirect("/onboarding/hogar");
  return user;
}

/** The same, for the app itself: a new account goes through the welcome first. */
export async function requireAppUser(): Promise<CurrentUser> {
  const user = await requireMember();
  if (user.welcome === "pending") redirect(WELCOME_HREF);
  return user;
}

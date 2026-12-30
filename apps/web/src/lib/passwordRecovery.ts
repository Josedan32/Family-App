import { useEffect, useState } from "react";

import { toProblem, UNAVAILABLE, type Problem } from "@/lib/api/errors";

const SLOW_AFTER_MS = 5_000;

/**
 * Sends a recovery form. `null` means the API did what was asked: only its
 * exact status counts, because a host may answer a 200 of its own while the
 * API wakes up.
 */
async function send(path: string, payload: object, expected: number): Promise<Problem | null> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (response.status === expected) return null;
    const body = await response.json().catch(() => null);
    return body?.type || response.status === 422 ? toProblem(body, response.status) : UNAVAILABLE;
  } catch {
    return UNAVAILABLE;
  }
}

export const requestResetLink = (email: string) =>
  send("/api/password/forgot", { email }, 202);

export const resetPassword = (token: string, newPassword: string) =>
  send("/api/password/reset", { token, new_password: newPassword }, 204);

/** Whether a request has been pending long enough to explain the wait. */
export function useSlowRequest(busy: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [busy]);
  return slow;
}

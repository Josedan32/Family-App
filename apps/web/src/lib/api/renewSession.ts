import { API_BASE_URL } from "./baseUrl";

export type Renewal =
  | { outcome: "renewed"; access: string; refresh: string }
  /** The API refused the session itself. `response` is its answer. */
  | { outcome: "rejected"; response: Response }
  /** No verdict: the network or the API failed, and the session may be fine. */
  | { outcome: "unavailable" };

/** Whether the API answers in time. A free host puts it to sleep when idle. */
export async function isApiAwake(timeoutMs: number): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE_URL}/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * The only place that exchanges a refresh token, for pages and proxy alike.
 * It holds no lock: several server instances may exchange the same token at
 * once, and the API answers each of them with a valid pair. Running out of
 * `timeoutMs` counts as unavailable.
 */
export async function renewSession(refreshToken: string, timeoutMs?: number): Promise<Renewal> {
  try {
    const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: "no-store",
      signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
    });
    if (response.status === 401) return { outcome: "rejected", response };
    if (!response.ok) return { outcome: "unavailable" };
    const pair = (await response.json()) as { access_token: string; refresh_token: string };
    return { outcome: "renewed", access: pair.access_token, refresh: pair.refresh_token };
  } catch {
    return { outcome: "unavailable" };
  }
}

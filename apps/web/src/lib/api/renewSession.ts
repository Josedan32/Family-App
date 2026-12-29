import { API_BASE_URL } from "./baseUrl";

export type Renewal =
  | { outcome: "renewed"; access: string; refresh: string }
  /** The API refused the session itself. `response` is its answer. */
  | { outcome: "rejected"; response: Response }
  /** No verdict: the network or the API failed, and the session may be fine. */
  | { outcome: "unavailable" };

/**
 * The only place that exchanges a refresh token, for pages and proxy alike.
 * It holds no lock: several server instances may exchange the same token at
 * once, and the API answers each of them with a valid pair.
 */
export async function renewSession(refreshToken: string): Promise<Renewal> {
  try {
    const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: "no-store",
    });
    if (response.status === 401) return { outcome: "rejected", response };
    if (!response.ok) return { outcome: "unavailable" };
    const pair = (await response.json()) as { access_token: string; refresh_token: string };
    return { outcome: "renewed", access: pair.access_token, refresh: pair.refresh_token };
  } catch {
    return { outcome: "unavailable" };
  }
}

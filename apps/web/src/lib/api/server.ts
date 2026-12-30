import { redirect } from "next/navigation";

import { API_BASE_URL } from "./baseUrl";
import { ApiError, toProblem, UNAVAILABLE } from "./errors";
import { renewSession } from "./renewSession";
import {
  clearSession,
  getAccessToken,
  getRefreshToken,
  isExpired,
  setSession,
} from "../session";

function send(path: string, token: string | undefined, init?: RequestInit): Promise<Response> {
  return fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
    // Financial data is never served stale.
    cache: "no-store",
  });
}

async function request<T>(path: string, token: string | undefined, init?: RequestInit): Promise<T> {
  const response = await send(path, token, init).catch((error: unknown) => {
    // How fetch reports that nobody answered; the error screen then retries.
    throw error instanceof TypeError ? new ApiError(UNAVAILABLE) : error;
  });
  if (response.status === 204) return undefined as T;

  const body = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(toProblem(body, response.status));
  return body as T;
}

/**
 * Server-side fetch with the current access token. No cookie writes here —
 * this runs during Server Component render (directly, or via `pageFetch`),
 * where Next.js forbids mutating cookies. A 401 is left for the caller.
 *
 * Middleware renews an expired session before the render, so a refresh cookie
 * without a usable access token means the API gave it no answer. Asking again
 * here would hold the page for as long as the API takes to wake up.
 */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const access = await getAccessToken();
  if (isExpired(access) && (await getRefreshToken())) throw new ApiError(UNAVAILABLE);
  return request<T>(path, access, init);
}

/**
 * For Server Component reads. Middleware has already renewed the session or
 * sent a rejected one to login, so a 401 here means there is none. Every other
 * status rethrows for the caller (or the route's error.tsx boundary) to turn
 * into a toast.
 */
export async function pageFetch<T>(path: string, init?: RequestInit): Promise<T> {
  try {
    return await apiFetch<T>(path, init);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/login");
    throw error;
  }
}

/**
 * The API's own response, after one transparent refresh attempt that persists
 * the new pair on success. Only legal to call from a Server Action or Route
 * Handler (the `/api/proxy` handler backing client-side calls) — never from a
 * Server Component render, since it writes cookies.
 */
export async function apiResponseWithRefresh(path: string, init?: RequestInit): Promise<Response> {
  const response = await send(path, await getAccessToken(), init);
  if (response.status !== 401) return response;

  const refresh = await getRefreshToken();
  if (!refresh) return response;

  const renewal = await renewSession(refresh);
  if (renewal.outcome === "unavailable") {
    return Response.json(UNAVAILABLE, { status: UNAVAILABLE.status });
  }
  if (renewal.outcome === "rejected") {
    await clearSession();
    return renewal.response;
  }
  await setSession(renewal.access, renewal.refresh);
  return send(path, renewal.access, init);
}

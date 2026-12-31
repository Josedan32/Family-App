import { API_BASE_URL } from "./baseUrl";
import { UNAVAILABLE } from "./errors";
import { visitorHeaders } from "./visitorHeaders";

/** Below the routes' maxDuration, so the page gets an answer and not a cut. */
const TIMEOUT_MS = 110_000;

/**
 * Posts a recovery form to the API. Not through the proxy: whoever forgot
 * their password has no session, and the proxy would try to renew one.
 */
export async function forwardPassword(path: string, request: Request): Promise<Response> {
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...visitorHeaders(request.headers) },
      body: await request.text(),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const contentType = response.headers.get("Content-Type");
    return new Response(response.status === 204 ? null : await response.text(), {
      status: response.status,
      headers: contentType ? { "Content-Type": contentType } : undefined,
    });
  } catch {
    return Response.json(UNAVAILABLE, { status: UNAVAILABLE.status });
  }
}

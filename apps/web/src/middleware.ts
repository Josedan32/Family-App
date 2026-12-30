import { NextResponse, type NextRequest } from "next/server";

import { isApiAwake, renewSession } from "@/lib/api/renewSession";
import { ACCESS, isExpired, REFRESH, sessionCookies } from "@/lib/session";

// Together they stay under 20 s: the host cuts middleware that takes 25 s to
// answer, and a renewal cut halfway loses the new tokens.
const HEALTH_TIMEOUT_MS = 5_000;
const RENEWAL_TIMEOUT_MS = 10_000;

/**
 * Renews the session before a page renders. A Server Component cannot write
 * cookies, so by the time one notices an expired token it is too late.
 */
export async function middleware(request: NextRequest): Promise<NextResponse> {
  const refresh = request.cookies.get(REFRESH)?.value;
  if (!refresh || !isExpired(request.cookies.get(ACCESS)?.value)) return NextResponse.next();

  // From here on, NextResponse.next() without a renewal keeps the cookies: the
  // page shows the error screen, which retries until the API answers.
  if (!(await isApiAwake(HEALTH_TIMEOUT_MS))) return NextResponse.next();

  const renewal = await renewSession(refresh, RENEWAL_TIMEOUT_MS);
  if (renewal.outcome === "unavailable") return NextResponse.next();

  if (renewal.outcome === "rejected") {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    const response = NextResponse.redirect(login);
    response.cookies.delete(ACCESS);
    response.cookies.delete(REFRESH);
    return response;
  }

  const cookies = sessionCookies(renewal.access, renewal.refresh);
  // Once for the render that follows, once for the browser.
  for (const { name, value } of cookies) request.cookies.set(name, value);
  const response = NextResponse.next({ request: { headers: request.headers } });
  for (const cookie of cookies) response.cookies.set(cookie);
  return response;
}

export const config = {
  // Pages only: no API routes, build output or files, and not the screens
  // that need no session.
  matcher: ["/((?!api/|_next/|login$|registro$|recuperar$|restablecer$|.*\\.[^/]+$).*)"],
};

import { NextResponse, type NextRequest } from "next/server";

import { renewSession } from "@/lib/api/renewSession";
import { ACCESS, isExpired, REFRESH, sessionCookies } from "@/lib/session";

/**
 * Renews the session before a page renders. A Server Component cannot write
 * cookies, so by the time one notices an expired token it is too late.
 */
export async function middleware(request: NextRequest): Promise<NextResponse> {
  const refresh = request.cookies.get(REFRESH)?.value;
  if (!refresh || !isExpired(request.cookies.get(ACCESS)?.value)) return NextResponse.next();

  const renewal = await renewSession(refresh);

  // Keeps the cookies: the page reports the failure and a retry can recover.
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
  // Pages only: no API routes, build output or files, and not the two screens
  // that need no session.
  matcher: ["/((?!api/|_next/|login$|registro$|.*\\.[^/]+$).*)"],
};

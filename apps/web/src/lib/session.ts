import { cookies } from "next/headers";

/**
 * Tokens live in httpOnly cookies, never in web storage.
 *
 * A refresh token kept in the browser's own storage APIs is readable by any
 * script that gets injected into the page. httpOnly means the browser will
 * send it and JavaScript cannot read it.
 */

export const ACCESS = "fh_access";
export const REFRESH = "fh_refresh";

const BASE = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

export function sessionCookies(access: string, refresh: string) {
  return [
    { ...BASE, name: ACCESS, value: access, maxAge: 60 * 15 },
    { ...BASE, name: REFRESH, value: refresh, maxAge: 60 * 60 * 24 * 30 },
  ];
}

/**
 * Whether an access token is missing, unreadable or past its `exp`. Only
 * decides when to renew: the API is what verifies the signature.
 */
export function isExpired(accessToken: string | undefined): boolean {
  try {
    const payload = accessToken!.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(atob(payload)) as { exp: number };
    return !(exp * 1000 > Date.now());
  } catch {
    return true;
  }
}

export async function setSession(access: string, refresh: string): Promise<void> {
  const jar = await cookies();
  for (const { name, value, ...options } of sessionCookies(access, refresh)) {
    jar.set(name, value, options);
  }
}

export async function clearSession(): Promise<void> {
  const jar = await cookies();
  jar.delete(ACCESS);
  jar.delete(REFRESH);
}

export async function getAccessToken(): Promise<string | undefined> {
  return (await cookies()).get(ACCESS)?.value;
}

export async function getRefreshToken(): Promise<string | undefined> {
  return (await cookies()).get(REFRESH)?.value;
}

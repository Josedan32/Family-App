// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { config, middleware } from "../middleware";

function jwt(secondsFromNow: number) {
  const payload = { sub: "u1", exp: Math.floor(Date.now() / 1000) + secondsFromNow };
  return `h.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.s`;
}

function visit(path: string, cookies: Record<string, string>) {
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
  return middleware(new NextRequest(`http://localhost${path}`, { headers: { cookie } }));
}

/** Fake timers do not reach the native AbortSignal.timeout. */
function useFakeClock() {
  vi.useFakeTimers();
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException("timed out", "TimeoutError")), ms);
    return controller.signal;
  });
}

/** A fetch that never answers, and fails as the real one does when aborted. */
function hang(init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
  });
}

/** An API that is awake and answers /auth/refresh with `status` and `body`. */
function renewalAnswers(status: number, body: unknown) {
  const fetchMock = vi.fn(async (url: string) =>
    url.endsWith("/health") ? Response.json({ status: "ok" }) : Response.json(body, { status }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const PAIR = { access_token: "new-access", refresh_token: "new-refresh" };

describe("middleware", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ["missing", {}],
    ["expired", { fh_access: jwt(-1) }],
    ["unreadable", { fh_access: "garbage" }],
  ])("renews when the access token is %s, for the browser and this request", async (_n, access) => {
    renewalAnswers(200, PAIR);
    const response = await visit("/finanzas", { ...access, fh_refresh: "old-refresh" });

    expect(response.cookies.get("fh_access")).toMatchObject({
      value: "new-access",
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    });
    expect(response.cookies.get("fh_refresh")).toMatchObject({
      value: "new-refresh",
      httpOnly: true,
    });
    const forwarded = response.headers.get("x-middleware-request-cookie");
    expect(forwarded).toContain("fh_access=new-access");
    expect(forwarded).toContain("fh_refresh=new-refresh");
    expect(forwarded).not.toContain("old-refresh");
  });

  it.each([
    ["the access token is still valid", { fh_access: jwt(60), fh_refresh: "r" }],
    ["there is no session at all", {}],
  ])("does not renew when %s", async (_n, cookies) => {
    const fetchMock = renewalAnswers(200, PAIR);
    const response = await visit("/", cookies);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBeNull();
  });

  it("goes to login and drops the cookies when the session is rejected", async () => {
    renewalAnswers(401, { type: "token_expired", title: "Tu sesión expiró", status: 401 });
    const response = await visit("/finanzas", { fh_refresh: "closed" });
    expect(new URL(response.headers.get("location")!).pathname).toBe("/login");
    expect(response.cookies.get("fh_access")?.value).toBe("");
    expect(response.cookies.get("fh_refresh")?.value).toBe("");
  });

  it("keeps the cookies when the API answers a 5xx", async () => {
    renewalAnswers(503, {});
    const response = await visit("/finanzas", { fh_refresh: "still-good" });
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("keeps the cookies when the network fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    const response = await visit("/finanzas", { fh_refresh: "still-good" });
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it.each([
    ["does not answer", () => hang],
    ["answers an error", () => async () => new Response("", { status: 503 })],
    ["cannot be reached", () => async () => Promise.reject(new TypeError("fetch failed"))],
  ])("does not spend the token while the API %s", async (_n, health) => {
    useFakeClock();
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        asked.push(new URL(url).pathname);
        return health()(init as never);
      }),
    );
    const pending = visit("/finanzas", { fh_refresh: "still-good" });
    await vi.advanceTimersByTimeAsync(5_000);
    const response = await pending;

    expect(asked).toEqual(["/api/v1/health"]);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("answers within 20 s when both the check and the renewal are slow", async () => {
    useFakeClock();
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) =>
        url.endsWith("/health")
          ? new Promise((resolve) => setTimeout(() => resolve(Response.json({})), 4_900))
          : hang(init),
      ),
    );
    let response: Response | undefined;
    void visit("/finanzas", { fh_refresh: "still-good" }).then((r) => (response = r));
    await vi.advanceTimersByTimeAsync(19_000);

    expect(response).toBeDefined();
    expect(response!.headers.get("location")).toBeNull();
    expect(response!.headers.get("set-cookie")).toBeNull();
  });

  it("runs on pages only", () => {
    const pattern = new RegExp(`^${config.matcher[0]}$`);
    for (const page of ["/", "/finanzas", "/personal/finanzas", "/onboarding/hogar"]) {
      expect(pattern.test(page), page).toBe(true);
    }
    for (const other of [
      "/api/proxy/me/transactions",
      "/api/session",
      "/_next/static/chunks/a.js",
      "/orbit-192.png",
      "/manifest.webmanifest",
      "/sw.js",
      "/login",
      "/registro",
      "/recuperar",
      "/restablecer",
    ]) {
      expect(pattern.test(other), other).toBe(false);
    }
  });
});

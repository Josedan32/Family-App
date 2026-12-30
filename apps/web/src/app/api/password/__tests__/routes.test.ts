// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as forgot from "../forgot/route";
import * as reset from "../reset/route";

const jar = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };
vi.mock("next/headers", () => ({ cookies: async () => jar }));

function apiAnswers(status: number, body?: unknown) {
  const fetchMock = vi.fn<typeof fetch>(
    async () => new Response(body === undefined ? null : JSON.stringify(body), { status }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function submit(route: { POST: (request: Request) => Promise<Response> }, body: unknown) {
  return route.POST(
    new Request("http://localhost/api/password", { method: "POST", body: JSON.stringify(body) }),
  );
}

const ROUTES = [
  ["forgot", forgot, "/auth/forgot-password", { email: "a@example.com" }],
  ["reset", reset, "/auth/reset-password", { token: "t", new_password: "a-long-password" }],
] as const;

describe.each(ROUTES)("password %s route", (_name, route, path, payload) => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it("gives a sleeping API time to wake up", () => {
    expect(route.maxDuration).toBe(120);
  });

  it("posts the body to the API without touching the session", async () => {
    const fetchMock = apiAnswers(400, { type: "x" });
    await submit(route, payload);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(new RegExp(`${path}$`));
    expect(init!.method).toBe("POST");
    expect(JSON.parse(init!.body as string)).toEqual(payload);
    expect(jar.get).not.toHaveBeenCalled();
    expect(jar.delete).not.toHaveBeenCalled();
  });

  it("hands an error back with its status and body", async () => {
    const problem = { type: "rate_limited", title: "Demasiados intentos", status: 429 };
    apiAnswers(429, problem);
    const response = await submit(route, payload);
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual(problem);
  });

  it("answers 503 when the API cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    const response = await submit(route, payload);
    expect(response.status).toBe(503);
    expect((await response.json()).type).toBe("unavailable");
  });
});

describe("a finished request", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it("passes the 202 of a requested link through and keeps the session", async () => {
    apiAnswers(202);
    expect((await submit(forgot, { email: "a@example.com" })).status).toBe(202);
    expect(jar.delete).not.toHaveBeenCalled();
  });

  it("drops this browser's session once the password has changed", async () => {
    apiAnswers(204);
    const response = await submit(reset, { token: "t", new_password: "a-long-password" });
    expect(response.status).toBe(204);
    expect(jar.delete.mock.calls.flat()).toEqual(["fh_access", "fh_refresh"]);
  });
});

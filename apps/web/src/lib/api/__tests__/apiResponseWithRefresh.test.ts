import { afterEach, describe, expect, it, vi } from "vitest";

const cookieStore = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieStore.has(name) ? { value: cookieStore.get(name) } : undefined),
    set: (name: string, value: string) => cookieStore.set(name, value),
    delete: (name: string) => cookieStore.delete(name),
  }),
}));

async function loadApiResponseWithRefresh() {
  const mod = await import("../server");
  return mod.apiResponseWithRefresh;
}

const problem = (status: number, type: string, title: string) => ({
  ok: false,
  status,
  json: async () => ({ type, title, status }),
});

describe("apiResponseWithRefresh", () => {
  afterEach(() => {
    cookieStore.clear();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("transparently refreshes and persists the new pair when the access token is expired", async () => {
    cookieStore.set("fh_access", "expired-access");
    cookieStore.set("fh_refresh", "still-valid-refresh");

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/auth/refresh")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ access_token: "new-access", refresh_token: "new-refresh" }),
        };
      }
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      if (auth === "Bearer new-access") {
        return { ok: true, status: 200, json: async () => ({ hello: "world" }) };
      }
      return problem(401, "unauthorized", "Sesión expirada");
    });
    vi.stubGlobal("fetch", fetchMock);

    const apiResponseWithRefresh = await loadApiResponseWithRefresh();
    const response = await apiResponseWithRefresh("/dashboard");
    expect(await response.json()).toEqual({ hello: "world" });
    expect(cookieStore.get("fh_access")).toBe("new-access");
    expect(cookieStore.get("fh_refresh")).toBe("new-refresh");
  });

  it("answers 401 when the refresh token is also invalid", async () => {
    cookieStore.set("fh_access", "expired-access");
    cookieStore.set("fh_refresh", "expired-refresh");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => problem(401, "unauthorized", "Sesión expirada")),
    );

    const apiResponseWithRefresh = await loadApiResponseWithRefresh();
    expect((await apiResponseWithRefresh("/dashboard")).status).toBe(401);
  });
});

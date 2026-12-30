import { afterEach, describe, expect, it, vi } from "vitest";

const cookieStore = new Map<string, string>();

/**
 * Mirrors the real restriction: Next.js throws if `cookies().set()` is called
 * outside a Server Action or Route Handler. `apiFetch`/`pageFetch` run during
 * Server Component render, so if either ever tries to write a cookie, this
 * mock throws exactly like the framework would.
 */
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieStore.has(name) ? { value: cookieStore.get(name) } : undefined),
    set: () => {
      throw new Error(
        "Cookies can only be modified in a Server Action or Route Handler.",
      );
    },
    delete: () => {
      throw new Error(
        "Cookies can only be modified in a Server Action or Route Handler.",
      );
    },
  }),
}));

const redirect = vi.fn((path: string) => {
  throw Object.assign(new Error(`NEXT_REDIRECT:${path}`), { digest: "NEXT_REDIRECT" });
});
vi.mock("next/navigation", () => ({ redirect }));

async function loadPageFetch() {
  const mod = await import("../server");
  return mod.pageFetch;
}

const problem = (status: number, type: string, title: string) => ({
  ok: false,
  status,
  json: async () => ({ type, title, status }),
});

describe("pageFetch", () => {
  afterEach(() => {
    cookieStore.clear();
    redirect.mockClear();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("returns the payload on success", async () => {
    cookieStore.set("fh_access", "valid-access");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ hello: "world" }) })),
    );

    const pageFetch = await loadPageFetch();
    await expect(pageFetch("/dashboard")).resolves.toEqual({ hello: "world" });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("goes to login when there is no session, without trying to renew it", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      void url;
      return problem(401, "unauthorized", "Sesión expirada");
    });
    vi.stubGlobal("fetch", fetchMock);

    const pageFetch = await loadPageFetch();
    await expect(pageFetch("/dashboard")).rejects.toThrow("NEXT_REDIRECT:/login");
    // Renewing writes cookies, which a render may not do: that is middleware's.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).not.toContain("/auth/refresh");
  });

  it("goes to login when the API rejects a token that has not expired", async () => {
    const payload = Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + 60 }));
    cookieStore.set("fh_access", `h.${payload.toString("base64url")}.s`);
    cookieStore.set("fh_refresh", "a-refresh");
    vi.stubGlobal("fetch", vi.fn(async () => problem(401, "unauthorized", "x")));

    const pageFetch = await loadPageFetch();
    await expect(pageFetch("/dashboard")).rejects.toThrow("NEXT_REDIRECT:/login");
  });

  it("reports an error, not a lost session, when the session could not be renewed", async () => {
    // Middleware drops the refresh cookie on a rejection. Still having it with
    // no usable access token means the API was unreachable.
    cookieStore.set("fh_refresh", "still-valid-refresh");
    const fetchMock = vi.fn(async () => problem(401, "unauthorized", "x"));
    vi.stubGlobal("fetch", fetchMock);

    const pageFetch = await loadPageFetch();
    await expect(pageFetch("/dashboard")).rejects.toMatchObject({
      status: 503,
      digest: "api-unavailable",
    });
    // Asking anyway would hold the page until a sleeping API wakes up.
    expect(fetchMock).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("reports the API as unavailable when it does not answer a live session", async () => {
    cookieStore.set("fh_access", "valid-access");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );

    const pageFetch = await loadPageFetch();
    await expect(pageFetch("/dashboard")).rejects.toMatchObject({ digest: "api-unavailable" });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("rethrows non-401 errors instead of redirecting", async () => {
    cookieStore.set("fh_access", "valid-access");
    vi.stubGlobal("fetch", vi.fn(async () => problem(404, "not_found", "No encontrado")));

    const pageFetch = await loadPageFetch();
    await expect(pageFetch("/members/x")).rejects.toMatchObject({ status: 404 });
    expect(redirect).not.toHaveBeenCalled();
  });
});

// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as forgot from "../password/forgot/route";
import * as reset from "../password/reset/route";
import * as proxy from "../proxy/[...path]/route";
import * as session from "../session/route";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => jar.set(name, value),
    delete: (name: string) => jar.delete(name),
  }),
}));

const INVENTED = { "X-Client-IP": "198.51.100.1", "X-Proxy-Secret": "guess" };
const post = (headers: Record<string, string>) =>
  new Request("http://localhost/api", { method: "POST", headers, body: '{"action":"login"}' });
const ctx = { params: Promise.resolve({ path: ["households", "join"] }) };

const ROUTES: [string, (request: Request) => Promise<Response>][] = [
  ["session", session.POST],
  ["forgot password", forgot.POST],
  ["reset password", reset.POST],
  ["proxy", (request) => proxy.POST(request, ctx)],
];

const fetchMock = vi.fn<typeof fetch>();
const sent = (call: number) => new Headers(fetchMock.mock.calls[call][1]!.headers);

describe("the address the API counts attempts by", () => {
  beforeEach(() => {
    jar.clear();
    fetchMock.mockReset().mockImplementation(async () => Response.json({}, { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("WEB_PROXY_SECRET", "shared");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each(ROUTES)("%s sends the visitor's own, never the browser's claim", async (_name, call) => {
    await call(post({ ...INVENTED, "x-real-ip": "203.0.113.7" }));
    expect(sent(0).get("x-client-ip")).toBe("203.0.113.7");
    expect(sent(0).get("x-proxy-secret")).toBe("shared");
  });

  it.each(ROUTES)("%s drops the browser's headers when it has none to send", async (_name, call) => {
    await call(post(INVENTED));
    expect(sent(0).has("x-client-ip")).toBe(false);
    expect(sent(0).has("x-proxy-secret")).toBe(false);
  });

  it("goes along again when the proxy retries with a renewed session", async () => {
    jar.set("fh_access", "old").set("fh_refresh", "refresh");
    fetchMock.mockImplementation(async (url) =>
      String(url).endsWith("/auth/refresh")
        ? Response.json({ access_token: "new", refresh_token: "next" })
        : Response.json({}, { status: jar.get("fh_access") === "new" ? 201 : 401 }),
    );

    const response = await proxy.POST(post({ "x-real-ip": "203.0.113.7" }), ctx);

    expect(response.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sent(2).get("authorization")).toBe("Bearer new");
    expect(sent(2).get("x-client-ip")).toBe("203.0.113.7");
    expect(sent(2).get("x-proxy-secret")).toBe("shared");
  });
});

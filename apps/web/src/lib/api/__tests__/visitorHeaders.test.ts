import { afterEach, describe, expect, it, vi } from "vitest";

import { visitorHeaders } from "../visitorHeaders";

const from = (headers: Record<string, string>) => visitorHeaders(new Headers(headers));

describe("visitorHeaders", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("names the visitor with the address the host wrote", () => {
    vi.stubEnv("WEB_PROXY_SECRET", "shared");
    expect(from({ "x-real-ip": "203.0.113.7" })).toEqual({
      "X-Client-IP": "203.0.113.7",
      "X-Proxy-Secret": "shared",
    });
  });

  it("ignores both headers when they come from the browser", () => {
    vi.stubEnv("WEB_PROXY_SECRET", "shared");
    const invented = { "x-client-ip": "198.51.100.1", "x-proxy-secret": "guess" };
    expect(from(invented)).toEqual({});
    expect(from({ ...invented, "x-real-ip": "203.0.113.7" })).toEqual({
      "X-Client-IP": "203.0.113.7",
      "X-Proxy-Secret": "shared",
    });
  });

  it("sends nothing while the secret is not set", () => {
    vi.stubEnv("WEB_PROXY_SECRET", "");
    expect(from({ "x-real-ip": "203.0.113.7" })).toEqual({});
  });
});

// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

async function rules(nodeEnv: string) {
  vi.stubEnv("NODE_ENV", nodeEnv);
  vi.resetModules();
  const { default: config } = await import("../../next.config");
  return config.headers!();
}

const forEveryRoute = async (nodeEnv: string) => {
  const rule = (await rules(nodeEnv)).find(({ source }) => source === "/:path*");
  return Object.fromEntries(rule!.headers.map(({ key, value }) => [key, value]));
};

describe("headers the web sends", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("protects every route", async () => {
    expect(await forEveryRoute("production")).toEqual({
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self' 'unsafe-inline'; " +
        "style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; " +
        "connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; " +
        "base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    });
  });

  it("lets only development evaluate code, which its reloading needs", async () => {
    const csp = (await forEveryRoute("development"))["Content-Security-Policy"];
    expect(csp).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval';");
  });

  it("still keeps the drawings and the map forever", async () => {
    for (const source of ["/repdb/:path*", "/travel/:path*"]) {
      expect(await rules("production")).toContainEqual({
        source,
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      });
    }
  });
});

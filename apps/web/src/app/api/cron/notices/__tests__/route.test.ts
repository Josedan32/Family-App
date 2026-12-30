// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as route from "../route";

const COUNTS = { sent: 2, skipped: 1, failed: 0 };

function run(authorization?: string) {
  return route.GET(
    new Request("http://localhost/api/cron/notices", {
      headers: authorization === undefined ? {} : { authorization },
    }),
  );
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

function hang(init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
  });
}

function api(health: (init?: RequestInit) => Promise<Response>, send = () => Response.json(COUNTS)) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
    url.endsWith("/health") ? health(init) : send(),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const awake = async () => Response.json({ status: "ok" });
const sends = (mock: ReturnType<typeof api>) =>
  mock.mock.calls.filter(([url]) => !url.endsWith("/health"));

describe("the daily notices job", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    vi.stubEnv("NOTICES_JOB_SECRET", "job-secret");
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("runs at 7 and 9 in Bogotá, never cached, with time to wake the API", () => {
    const config = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8"));
    expect(config.crons).toEqual([
      { path: "/api/cron/notices", schedule: "0 12 * * *" },
      { path: "/api/cron/notices", schedule: "0 14 * * *" },
    ]);
    expect(route.dynamic).toBe("force-dynamic");
    expect(route.maxDuration).toBe(300);
  });

  it.each([undefined, "", "Bearer ", "Bearer wrong", "cron-secret"])(
    "refuses %j without calling the API",
    async (authorization) => {
      const fetchMock = api(awake);
      expect((await run(authorization)).status).toBe(401);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each(["", undefined])("refuses everyone while CRON_SECRET is %j", async (value) => {
    vi.stubEnv("CRON_SECRET", value);
    const fetchMock = api(awake);
    expect((await run("Bearer ")).status).toBe(401);
    expect((await run("Bearer undefined")).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks the API to send, with its own secret, and answers the counts", async () => {
    const fetchMock = api(awake);
    const response = await run("Bearer cron-secret");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(COUNTS);
    const [[url, init]] = sends(fetchMock);
    expect(url).toMatch(/\/internal\/notices\/send$/);
    expect(init).toMatchObject({ method: "POST", headers: { "X-Job-Secret": "job-secret" } });
  });

  it("waits for a sleeping API, then sends once", async () => {
    useFakeClock();
    const startedAt = Date.now();
    const fetchMock = api(async (init) => {
      const elapsed = Date.now() - startedAt;
      if (elapsed < 40_000) return hang(init);
      if (elapsed < 70_000) return new Response(null, { status: 502 });
      return awake();
    });
    const pending = run("Bearer cron-secret");
    await vi.advanceTimersByTimeAsync(100_000);

    expect((await pending).status).toBe(200);
    expect(sends(fetchMock)).toHaveLength(1);
  });

  it("gives up after 120 seconds without sending", async () => {
    useFakeClock();
    const fetchMock = api(hang);
    const pending = run("Bearer cron-secret");
    await vi.advanceTimersByTimeAsync(120_000);

    expect((await pending).status).toBe(503);
    expect(sends(fetchMock)).toHaveLength(0);
  });

  it("fails visibly when the API refuses or the call breaks", async () => {
    api(awake, () => new Response("private detail", { status: 404 }));
    const refused = await run("Bearer cron-secret");
    expect(refused.status).toBe(502);
    expect(await refused.text()).not.toContain("private detail");

    api(awake, () => {
      throw new TypeError("fetch failed");
    });
    expect((await run("Bearer cron-secret")).status).toBe(502);
  });
});

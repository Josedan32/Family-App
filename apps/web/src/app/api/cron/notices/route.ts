import { timingSafeEqual } from "node:crypto";

import { API_BASE_URL } from "@/lib/api/baseUrl";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** The API's host puts it to sleep after 15 idle minutes. */
const WAKE_LIMIT_MS = 120_000;
const HEALTH_TIMEOUT_MS = 30_000;
const RETRY_AFTER_MS = 3_000;
/** What is left of maxDuration after the longest wake-up, with some to spare. */
const SEND_TIMEOUT_MS = 170_000;

function isScheduler(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(request.headers.get("authorization") ?? "");
  return expected.length === received.length && timingSafeEqual(expected, received);
}

async function wakeApi(): Promise<boolean> {
  const deadline = Date.now() + WAKE_LIMIT_MS;
  for (;;) {
    const left = deadline - Date.now();
    if (left <= 0) return false;
    try {
      const response = await fetch(`${API_BASE_URL}/health`, {
        cache: "no-store",
        signal: AbortSignal.timeout(Math.min(HEALTH_TIMEOUT_MS, left)),
      });
      if (response.ok) return true;
    } catch {
      // Still waking up.
    }
    const pause = Math.min(RETRY_AFTER_MS, deadline - Date.now());
    if (pause > 0) await new Promise((resolve) => setTimeout(resolve, pause));
  }
}

function failure(status: number, error: string): Response {
  console.error(`Notices job: ${error}`);
  return Response.json({ error }, { status });
}

/** Called by the two cron jobs in vercel.json. The API decides who gets what. */
export async function GET(request: Request): Promise<Response> {
  if (!isScheduler(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!(await wakeApi())) return failure(503, "the API did not wake up");

  try {
    const response = await fetch(`${API_BASE_URL}/internal/notices/send`, {
      method: "POST",
      headers: { "X-Job-Secret": process.env.NOTICES_JOB_SECRET ?? "" },
      cache: "no-store",
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (!response.ok) return failure(502, `the API answered ${response.status}`);
    const { sent, skipped, failed } = await response.json();
    console.log(`Notices job: ${sent} sent, ${skipped} skipped, ${failed} failed`);
    return Response.json({ sent, skipped, failed });
  } catch {
    return failure(502, "the call to the API failed");
  }
}

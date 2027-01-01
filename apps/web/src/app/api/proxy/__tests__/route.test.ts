// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { DELETE, GET, POST } from "../[...path]/route";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "token" }), set: vi.fn(), delete: vi.fn() }),
}));

const ctx = { params: Promise.resolve({ path: ["me", "transactions"] }) };
const url = "http://localhost/api/proxy/me/transactions";

function apiAnswers(status: number, body: unknown) {
  const payload = status === 204 ? null : JSON.stringify(body);
  const fetchMock = vi.fn(
    async () =>
      new Response(payload, { status, headers: { "Content-Type": "application/json" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("proxy route", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [200, { items: [] }],
    [201, { id: "t1" }],
    [403, { type: "not_visible", title: "No tienes acceso a esta información", status: 403 }],
    [404, { detail: "Not Found" }],
    [422, { detail: [{ loc: ["body", "name"], type: "string_too_long" }] }],
    [500, { detail: "boom" }],
  ])("passes a %i through with its own body", async (status, body) => {
    apiAnswers(status, body);
    const response = await GET(new Request(url), ctx);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(body);
  });

  it("passes a 204 through without a body", async () => {
    apiAnswers(204, null);
    const response = await DELETE(new Request(url, { method: "DELETE" }), ctx);
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
  });

  it("keeps the status of an error that is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Internal Server Error", { status: 500 })),
    );
    const response = await GET(new Request(url), ctx);
    expect(response.status).toBe(500);
    expect(await response.text()).toBe("Internal Server Error");
  });

  it("hands a file over byte by byte, with its name and without a copy kept", async () => {
    // Not valid UTF-8: read as text, it would come out broken.
    const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0xfe, 0x00, 0x80]);
    const file = {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="orbit.xlsx"',
      "Cache-Control": "no-store",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(bytes, { headers: { ...file, "X-Internal": "1" } })),
    );
    const response = await GET(new Request(url), ctx);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    for (const [name, value] of Object.entries(file)) {
      expect(response.headers.get(name)).toBe(value);
    }
    expect(response.headers.get("X-Internal")).toBeNull();
  });

  it("forwards the query string and the body", async () => {
    const fetchMock = apiAnswers(201, { id: "t1" });
    await POST(new Request(`${url}?a=1`, { method: "POST", body: '{"name":"x"}' }), ctx);
    const [target, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(target).toMatch(/\/me\/transactions\?a=1$/);
    expect(init).toMatchObject({ method: "POST", body: '{"name":"x"}' });
  });
});

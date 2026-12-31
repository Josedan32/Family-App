import { afterEach, describe, expect, it, vi } from "vitest";

import { newId } from "../newId";

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => vi.unstubAllGlobals());

describe("newId", () => {
  it("is a different UUID each time", () => {
    expect(newId()).toMatch(V4);
    expect(newId()).not.toBe(newId());
  });

  // Over plain http on a network address the browser has no randomUUID.
  it("still makes one where randomUUID does not exist", () => {
    const random = crypto.getRandomValues.bind(crypto);
    vi.stubGlobal("crypto", { getRandomValues: random });
    expect(newId()).toMatch(V4);
    expect(newId()).not.toBe(newId());
  });
});

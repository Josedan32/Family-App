import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";

import { NoteDraft, WAIT_MS, type NoteWire } from "../draft";
import type { Note, Written } from "../notes";

const PLACE = { area_id: null, group_name: null, pinned: false };
const problem = (type: string, status: number) => new ApiError({ type, title: type, status });
const note = (title: string, body: string, minute = 0): Note => ({
  id: "n1", title, body, ...PLACE,
  edited_at: new Date(Date.UTC(2027, 0, 1, 10, minute)).toISOString(),
});

/** One note in the API, with the rules that matter here. */
function api(stored: Note | null = null) {
  const state = { stored, calls: [] as string[], down: false, loseAnswer: false, atOnce: 0, most: 0 };
  let minute = 1;
  const answer = async <T,>(call: string, act: () => T): Promise<T> => {
    state.calls.push(call);
    state.most = Math.max(state.most, ++state.atOnce);
    await new Promise((resolve) => setTimeout(resolve, 100));
    state.atOnce--;
    if (state.down) throw new TypeError("Failed to fetch");
    const result = act();
    if (state.loseAnswer) throw new TypeError("Failed to fetch");
    return result;
  };
  const wire: NoteWire = {
    create: (fields) =>
      answer("create", () => (state.stored ??= { ...note(fields.title, fields.body, minute++), ...fields, edited_at: note("", "", minute).edited_at })),
    write: (_, { edited_at, ...fields }) =>
      answer("write", () => {
        if (!state.stored) throw problem("not_found", 404);
        if (edited_at !== state.stored.edited_at) throw problem("note_changed", 409);
        return (state.stored = { ...state.stored, ...fields, edited_at: note("", "", ++minute).edited_at });
      }),
    place: (_, fields) => answer("place", () => (state.stored = { ...state.stored!, ...fields })),
    read: () =>
      answer("read", () => {
        if (!state.stored) throw problem("not_found", 404);
        return state.stored;
      }),
  };
  return { state, wire };
}

function open(server: ReturnType<typeof api>, from: Note | null = server.state.stored) {
  const screen: Written = { title: from?.title ?? "", body: from?.body ?? "" };
  const states: string[] = [];
  const draft = new NoteDraft("n1", from, PLACE, server.wire, ({ state }) => {
    if (states.at(-1) !== state) states.push(state);
  });
  const read = () => ({ ...screen });
  draft.attach(read);
  const type = (fields: Partial<Written>) => {
    Object.assign(screen, fields);
    draft.touch();
  };
  return { draft, type, states, close: () => draft.detach(read) };
}
const pass = (ms = WAIT_MS + 1_000) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("a note that saves itself", () => {
  it("is created once, at the first letter, however fast the rest comes", async () => {
    const server = api();
    const { draft, type, states } = open(server);
    for (const title of ["R", "Re", "Red", "Redes"]) type({ title });
    expect(server.state.calls).toEqual(["create"]);
    await pass();
    expect(server.state.calls).toEqual(["create", "write"]);
    expect(server.state.stored?.title).toBe("Redes");
    expect(draft.state).toBe("saved");
    expect(states).toEqual(["saving", "saved"]);
  });

  it("is never created while it is empty", async () => {
    const server = api();
    const { type, close } = open(server);
    type({ title: "  ", body: "&nbsp;" });
    close();
    await pass();
    expect(server.state.calls).toEqual([]);
  });

  it("waits for a pause, and sends only what changed", async () => {
    const server = api(note("Redes", "uno"));
    const write = vi.spyOn(server.wire, "write");
    const { type } = open(server);
    type({ body: "uno d" });
    await pass(WAIT_MS - 1);
    type({ body: "uno dos" });
    await pass(WAIT_MS - 1);
    expect(write).not.toHaveBeenCalled();
    await pass();
    expect(write.mock.calls.map(([, fields]) => Object.keys(fields))).toEqual([["body", "edited_at"]]);
  });

  it("saves nothing when it is only opened, or when the change is undone", async () => {
    const server = api(note("Redes", "* uno"));
    const { draft, type, close } = open(server);
    draft.opened("* uno", "- uno");
    type({ body: "- uno" });
    await pass();
    close();
    await pass();
    expect(server.state.calls).toEqual([]);
  });

  it("never has two saves of the same note at once", async () => {
    const server = api(note("Redes", "uno"));
    const { draft, type } = open(server);
    type({ body: "dos" });
    void draft.flush();
    type({ body: "tres" });
    void draft.flush();
    void draft.place({ pinned: true });
    await pass();
    expect(server.state.most).toBe(1);
    expect(server.state.stored).toMatchObject({ body: "tres", pinned: true });
    expect(draft.state).toBe("saved");
  });

  it("is saved when its screen closes, without waiting for the pause", async () => {
    const server = api(note("Redes", "uno"));
    const { type, close } = open(server);
    type({ body: "dos" });
    close();
    expect(server.state.calls).toEqual(["write"]);
    await pass();
    expect(server.state.stored?.body).toBe("dos");
  });

  it("keeps what was written without a connection, and saves all of it later", async () => {
    const server = api(note("Redes", "uno"));
    server.state.down = true;
    const { draft, type } = open(server);
    type({ body: "dos" });
    await pass();
    expect(draft.state).toBe("failed");
    type({ title: "Redes 2", body: "dos y tres" });
    await pass();
    server.state.down = false;
    void draft.flush();
    await pass();
    expect(draft.state).toBe("saved");
    expect(server.state.stored).toMatchObject({ title: "Redes 2", body: "dos y tres" });
  });

  it("does not take its own save for another screen when the answer was lost", async () => {
    const server = api(note("Redes", "uno"));
    server.state.loseAnswer = true;
    const { draft, type } = open(server);
    type({ body: "dos" });
    await pass();
    server.state.loseAnswer = false;
    type({ body: "dos y tres" });
    await pass();
    expect(draft.state).toBe("saved");
    expect(server.state.stored?.body).toBe("dos y tres");
  });

  it("creates it once even if the first answer was lost", async () => {
    const server = api();
    server.state.loseAnswer = true;
    const { draft, type } = open(server);
    type({ title: "R" });
    await pass();
    server.state.loseAnswer = false;
    type({ title: "Redes" });
    await pass();
    expect(draft.state).toBe("saved");
    expect(server.state.stored?.title).toBe("Redes");
  });

  it("does not save a note left without text", async () => {
    const server = api(note("Redes", "uno"));
    const { draft, type } = open(server);
    type({ title: "", body: "" });
    await pass();
    expect(draft.state).toBe("empty");
    expect(server.state.calls).toEqual([]);
    type({ title: "Otra" });
    await pass();
    expect(server.state.stored?.title).toBe("Otra");
  });

  it("goes without an area when its own was deleted before the first letter", async () => {
    const server = api();
    const create = vi.spyOn(server.wire, "create").mockRejectedValueOnce(problem("not_found", 404));
    const draft = new NoteDraft("n1", null, { ...PLACE, area_id: "a" }, server.wire, () => undefined);
    draft.attach(() => ({ title: "R", body: "" }));
    draft.touch();
    await pass();
    expect(create.mock.calls.map(([fields]) => fields.area_id)).toEqual(["a", null]);
    expect(draft.state).toBe("saved");
  });
});

describe("a note that changed in another screen", () => {
  async function conflict() {
    const server = api(note("Redes", "uno"));
    const mine = open(server);
    server.state.stored = note("Redes", "del otro", 30);
    mine.type({ body: "mío" });
    await pass();
    expect(mine.draft.state).toBe("changed");
    expect(mine.draft.other?.body).toBe("del otro");
    mine.type({ body: "mío y más" });
    await pass();
    expect(server.state.stored.body).toBe("del otro");
    return { server, ...mine };
  }

  it("asks, and keeps this version when told to", async () => {
    const { server, draft } = await conflict();
    draft.keepMine();
    await pass();
    expect(server.state.stored?.body).toBe("mío y más");
    expect(draft.state).toBe("saved");
  });

  it("asks, and shows the other one when told to", async () => {
    const { server, draft, close } = await conflict();
    draft.takeOther();
    expect(draft.version).toBe(1);
    expect(draft.written.body).toBe("del otro");
    close();
    await pass();
    expect(server.state.stored?.body).toBe("del otro");
  });

  it("can go to a note of its own, which is not the same one", async () => {
    const { server, draft } = await conflict();
    const create = vi.spyOn(server.wire, "create").mockResolvedValue(note("Redes", "mío y más"));
    const apart = new NoteDraft("n2", null, draft.other!, server.wire, () => undefined, draft.written);
    apart.touch();
    await pass();
    expect(create.mock.calls[0][0]).toEqual({ id: "n2", title: "Redes", body: "mío y más", ...PLACE });
  });

  it("asks too when the other screen deleted it", async () => {
    const server = api(note("Redes", "uno"));
    const { draft, type } = open(server);
    server.state.stored = null;
    type({ body: "dos" });
    await pass();
    expect(draft.state).toBe("changed");
    expect(draft.other).toBeNull();
    expect(draft.written.body).toBe("dos");
  });

  it("takes a newer one without asking only if nothing was written here", async () => {
    const server = api(note("Redes", "uno"));
    const { draft, type } = open(server);
    draft.adopt(note("Redes", "nuevo", 30));
    expect(draft.written.body).toBe("nuevo");
    draft.attach(() => ({ title: "Redes", body: "mío" }));
    type({});
    draft.adopt(note("Redes", "más nuevo", 40));
    expect(draft.written.body).toBe("mío");
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";

import { emptyDoc, isSame, pagesIn, withoutPages, withPages, type Doc } from "../document";
import { NoteDraft, WAIT_MS, type NoteWire, type Screen } from "../draft";
import type { Note, Written } from "../notes";

const PLACE = { parent_id: null, area_id: null };
const p = (text: string) => ({ type: "paragraph", ...(text && { content: [{ type: "text", text }] }) });
/** A line of text, and then the blocks of these pages. */
const doc = (text: string, ...pages: string[]): Doc => ({
  type: "doc", attrs: { version: 1 },
  content: [p(text), ...pages.map((id) => ({ type: "pageBlock", attrs: { id } }))],
});
const problem = (type: string, status: number) => new ApiError({ type, title: type, status });
const note = (title: string, text: string | Doc, minute = 0): Note => ({
  id: "n1", title, icon: null, content: typeof text === "string" ? doc(text) : text, ...PLACE,
  position: 0, pinned: false,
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
      answer("create", () => (state.stored ??= { ...note("", "", ++minute), ...fields })),
    write: (_, { edited_at, ...fields }) =>
      answer("write", () => {
        if (!state.stored) throw problem("not_found", 404);
        if (edited_at !== state.stored.edited_at) throw problem("note_changed", 409);
        return (state.stored = { ...state.stored, ...fields, edited_at: note("", "", ++minute).edited_at });
      }),
    strays: async (_, pages) => pages.filter((id) => !pagesIn(state.stored!.content).includes(id)),
    read: () =>
      answer("read", () => {
        if (!state.stored) throw problem("not_found", 404);
        return state.stored;
      }),
  };
  return { state, wire };
}

function open(server: ReturnType<typeof api>, from: Note | null = server.state.stored) {
  const now: Written = { title: from?.title ?? "", icon: from?.icon ?? null, content: from?.content ?? emptyDoc() };
  const states: string[] = [];
  const draft = new NoteDraft("n1", from, PLACE, server.wire, ({ state }) => {
    if (states.at(-1) !== state) states.push(state);
  });
  const screen: Screen = {
    read: () => ({ ...now }),
    movePages: (gone, added, like) => void (now.content = withPages(withoutPages(now.content, gone), added, like)),
  };
  draft.attach(screen);
  const type = (fields: Partial<Written>) => {
    Object.assign(now, fields);
    draft.touch();
  };
  return { draft, type, states, close: () => draft.detach(screen) };
}
const pass = (ms = WAIT_MS + 1_000) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("a note that saves itself", () => {
  it("is created once, when it is opened, however fast the rest comes", async () => {
    const server = api();
    const { draft, type, states } = open(server);
    draft.create();
    for (const title of ["R", "Re", "Red", "Redes"]) type({ title });
    expect(server.state.calls).toEqual(["create"]);
    await pass();
    expect(server.state.calls).toEqual(["create", "write"]);
    expect(server.state.stored?.title).toBe("Redes");
    expect(draft.state).toBe("saved");
    expect(states).toEqual(["saving", "saved"]);
  });

  it("waits for a pause, and sends only what changed", async () => {
    const server = api(note("Redes", "uno"));
    const write = vi.spyOn(server.wire, "write");
    const { type } = open(server);
    type({ content: doc("uno d") });
    await pass(WAIT_MS - 1);
    type({ content: doc("uno dos") });
    await pass(WAIT_MS - 1);
    expect(write).not.toHaveBeenCalled();
    await pass();
    expect(write.mock.calls.map(([, fields]) => Object.keys(fields))).toEqual([["content", "edited_at"]]);
  });

  it("saves nothing when it is only opened, or when the change is undone", async () => {
    const server = api(note("Redes", "uno"));
    const { draft, type, close } = open(server);
    // The editor writes the same with one attribute more.
    const canonical = { ...doc("uno"), content: [{ ...p("uno"), attrs: { bg: null } }] };
    draft.opened(server.state.stored!.content, canonical);
    type({ content: canonical });
    await pass();
    close();
    await pass();
    expect(server.state.calls).toEqual([]);
  });

  it("never has two saves of the same note at once", async () => {
    const server = api(note("Redes", "uno"));
    const { draft, type } = open(server);
    type({ content: doc("dos") });
    void draft.flush();
    type({ content: doc("tres") });
    void draft.flush();
    await pass();
    expect(server.state.most).toBe(1);
    expect(server.state.stored).toMatchObject({ content: doc("tres") });
    expect(draft.state).toBe("saved");
  });

  it("is saved when its screen closes, without waiting for the pause", async () => {
    const server = api(note("Redes", "uno"));
    const { type, close } = open(server);
    type({ content: doc("dos") });
    close();
    expect(server.state.calls).toEqual(["write"]);
    await pass();
    expect(server.state.stored?.content).toEqual(doc("dos"));
  });

  it("keeps what was written without a connection, and saves all of it later", async () => {
    const server = api(note("Redes", "uno"));
    server.state.down = true;
    const { draft, type } = open(server);
    type({ content: doc("dos") });
    await pass();
    expect(draft.state).toBe("failed");
    type({ title: "Redes 2", content: doc("dos y tres") });
    await pass();
    server.state.down = false;
    void draft.flush();
    await pass();
    expect(draft.state).toBe("saved");
    expect(server.state.stored).toMatchObject({ title: "Redes 2", content: doc("dos y tres") });
  });

  it("does not take its own save for another screen when the answer was lost", async () => {
    const server = api(note("Redes", "uno"));
    server.state.loseAnswer = true;
    const { draft, type } = open(server);
    type({ content: doc("dos") });
    await pass();
    server.state.loseAnswer = false;
    type({ content: doc("dos y tres") });
    await pass();
    expect(draft.state).toBe("saved");
    expect(server.state.stored?.content).toEqual(doc("dos y tres"));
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

  it("goes to no area when its own was deleted meanwhile", async () => {
    const server = api();
    const create = vi.spyOn(server.wire, "create").mockRejectedValueOnce(problem("not_found", 404));
    const draft = new NoteDraft("n1", null, { ...PLACE, area_id: "a" }, server.wire, () => undefined);
    draft.create();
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
    mine.type({ content: doc("mío") });
    await pass();
    expect(mine.draft.state).toBe("changed");
    expect(mine.draft.other?.content).toEqual(doc("del otro"));
    mine.type({ content: doc("mío y más") });
    await pass();
    expect(server.state.stored?.content).toEqual(doc("del otro"));
    return { server, ...mine };
  }

  it("asks, and keeps this version when told to", async () => {
    const { server, draft } = await conflict();
    draft.keepMine();
    await pass();
    expect(server.state.stored?.content).toEqual(doc("mío y más"));
    expect(draft.state).toBe("saved");
  });

  it("asks, and shows the other one when told to", async () => {
    const { server, draft, close } = await conflict();
    draft.takeOther();
    expect(draft.version).toBe(1);
    expect(draft.written.content).toEqual(doc("del otro"));
    close();
    await pass();
    expect(server.state.stored?.content).toEqual(doc("del otro"));
  });

  it("can go to a note of its own, which is not the same one", async () => {
    const { server, draft } = await conflict();
    const create = vi.spyOn(server.wire, "create").mockResolvedValue(note("Redes", "mío y más"));
    const apart = new NoteDraft("n2", null, PLACE, server.wire, () => undefined, draft.written);
    apart.create();
    await pass();
    expect(create.mock.calls[0][0]).toEqual({ id: "n2", title: "Redes", icon: null, content: doc("mío y más"), ...PLACE });
  });

  it("asks too when the other screen deleted it", async () => {
    const server = api(note("Redes", "uno"));
    const { draft, type } = open(server);
    server.state.stored = null;
    type({ content: doc("dos") });
    await pass();
    expect(draft.state).toBe("changed");
    expect(draft.other).toBeNull();
    expect(draft.written.content).toEqual(doc("dos"));
  });

  it("takes a newer one without asking only if nothing was written here", async () => {
    const server = api(note("Redes", "uno"));
    const { draft } = open(server);
    draft.adopt(note("Redes", "nuevo", 30));
    expect(draft.written.content).toEqual(doc("nuevo"));
    // Drawn again, and written on.
    const mine = { title: "Redes", icon: null, content: doc("mío") };
    draft.attach({ read: () => mine, movePages: () => undefined });
    draft.touch();
    draft.adopt(note("Redes", "más nuevo", 40));
    expect(draft.written.content).toEqual(doc("mío"));
  });
});

describe("a page with others inside", () => {
  it("keeps what is being written when one of them is deleted in the tree", async () => {
    const server = api(note("Redes", doc("uno", "a", "b")));
    const { draft, type } = open(server);
    type({ content: doc("uno y más", "a", "b") });
    // The tree answers with its text already without that block.
    server.state.stored = note("Redes", doc("uno", "b"), 30);
    draft.rebase(server.state.stored);
    await pass();
    expect(draft.state).toBe("saved");
    expect(isSame(server.state.stored.content, doc("uno y más", "b"))).toBe(true);
  });

  it("does not ask when another screen only changed which pages are inside", async () => {
    const server = api(note("Redes", doc("uno", "a")));
    const { draft, type } = open(server);
    server.state.stored = note("Redes", doc("uno", "a", "c"), 30);
    type({ content: doc("mío", "a") });
    await pass();
    expect(draft.state).toBe("saved");
    expect(isSame(server.state.stored.content, doc("mío", "a", "c"))).toBe(true);
  });

  it("does not throw away the pages made in the other version", async () => {
    const server = api(note("Redes", doc("uno", "a")));
    const { draft, type } = open(server);
    server.state.stored = note("Redes", doc("del otro", "a", "c"), 30);
    type({ content: doc("mío", "a") });
    await pass();
    expect(draft.state).toBe("changed");
    draft.keepMine();
    await pass();
    expect(isSame(server.state.stored.content, doc("mío", "a", "c"))).toBe(true);
  });

  it("sends nothing while the tree is changing, and everything after", async () => {
    const server = api(note("Redes", "uno"));
    const { draft, type } = open(server);
    const letGo = await draft.hold();
    type({ content: doc("dos") });
    await pass();
    expect(server.state.calls).toEqual([]);
    letGo();
    await pass();
    expect(server.state.stored?.content).toEqual(doc("dos"));
  });
});

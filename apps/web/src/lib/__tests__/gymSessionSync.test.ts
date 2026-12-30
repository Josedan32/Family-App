import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiLine, apiSession, apiSet, routineLine, routineOf } from "@/test/gymSession";
import { sessionServer } from "@/test/gymSessionServer";

import { editSet, startRoutine, type TrainedSession } from "../gym/session";
import {
  adopt, clearGymStorage, edit, entriesOf, forgetLoaded, hasUnsent, isPending, readEntry, start,
} from "../gym/sessionStore";
import { keepMine, removeSession, refresh, syncAll, takeTheirs } from "../gym/sessionSync";

const ME = "u1";
const at = (minute: number) => new Date(Date.UTC(2026, 11, 30, 23, minute));
const fresh = (id = "s1", minute = 0) => startRoutine(id, routineOf(routineLine()), at(minute));
const mark = (index: number) => (session: TrainedSession) =>
  editSet(session, session.lines[0].id, session.lines[0].sets[index].id, { done: true });
const finish = (session: TrainedSession) => ({ ...session, finishedAt: at(50).toISOString() });
const stored = () => Object.keys(localStorage).filter((key) => key.startsWith("fh:gym:"));
const doneOf = (id = "s1") => server.sessions.get(id)?.exercises[0].sets.filter((s) => s.done).length;
let server: ReturnType<typeof sessionServer>;

beforeEach(() => {
  clearGymStorage();
  localStorage.clear();
  server = sessionServer();
});

describe("saving without losing anything", () => {
  it("keeps every change on the device at once, by member", () => {
    start(ME, fresh());
    edit(ME, "s1", mark(0));
    forgetLoaded(); // The tab was closed.
    expect(readEntry(ME, "s1")!.session.lines[0].sets[0].done).toBe(true);
    expect(isPending(readEntry(ME, "s1")!)).toBe(true);
    expect(entriesOf("u2")).toEqual([]);
  });

  it("sends the last state once the signal is back, without duplicates", async () => {
    start(ME, fresh());
    server.offline = true;
    for (const index of [0, 1, 2]) {
      edit(ME, "s1", mark(index));
      expect(await syncAll(ME)).toBe(false);
    }
    forgetLoaded();
    server.offline = false;
    expect(await syncAll(ME)).toBe(true);
    expect(server.sessions.size).toBe(1);
    expect(server.sessions.get("s1")!.exercises[0].sets.map((s) => s.done)).toEqual([true, true, true]);
    expect(isPending(readEntry(ME, "s1")!)).toBe(false);
  });

  it("does not take a lost answer for someone else's change", async () => {
    start(ME, fresh());
    server.loseAnswer = true; // Saved, but the phone never knew.
    expect(await syncAll(ME)).toBe(false);
    edit(ME, "s1", mark(0));
    forgetLoaded();
    expect(await syncAll(ME)).toBe(true);
    expect(readEntry(ME, "s1")).toMatchObject({ problem: null, revision: 2 });
    expect(doneOf()).toBe(1);
  });

  it("sends what changed while it was sending", async () => {
    start(ME, fresh());
    server.onPut = () => {
      server.onPut = null;
      edit(ME, "s1", mark(1));
    };
    await syncAll(ME);
    expect(doneOf()).toBe(1);
    expect(isPending(readEntry(ME, "s1")!)).toBe(false);
  });

  it("goes on trying when the API is asleep or the login expired", async () => {
    start(ME, fresh());
    for (const status of [500, 503, 401, 429]) {
      server.fail = { status, type: "x", title: "x" };
      expect(await syncAll(ME)).toBe(false);
      expect(readEntry(ME, "s1")!.problem).toBeNull();
    }
  });

  it("leaves the device once a finished session is confirmed, not before", async () => {
    start(ME, fresh());
    await syncAll(ME);
    expect(stored()).toHaveLength(1);
    server.offline = true;
    edit(ME, "s1", finish);
    await syncAll(ME);
    expect(stored()).toHaveLength(1);
    expect(hasUnsent()).toBe(true);
    server.offline = false;
    await syncAll(ME);
    expect(stored()).toEqual([]);
    expect(hasUnsent()).toBe(false);
    // Whoever has it on screen still sees it.
    expect(readEntry(ME, "s1")!.session.finishedAt).not.toBeNull();
  });

  it("sends an earlier session first, so the open one does not collide", async () => {
    server.offline = true;
    start(ME, fresh("late", 55));
    start(ME, finish(fresh("early", 0)));
    await syncAll(ME);
    server.offline = false;
    expect(await syncAll(ME)).toBe(true);
    expect([...server.sessions.keys()]).toEqual(["early", "late"]);
  });

  it("keeps working when the browser refuses to store", () => {
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    start(ME, fresh());
    edit(ME, "s1", mark(0));
    expect(readEntry(ME, "s1")!.session.lines[0].sets[0].done).toBe(true);
    refuse.mockRestore();
  });

  it("forgets everyone's on logging out, and a late answer does not bring it back", async () => {
    start(ME, fresh());
    server.onPut = () => clearGymStorage();
    await syncAll(ME);
    expect(stored()).toEqual([]);
    expect(entriesOf(ME)).toEqual([]);
  });
});

describe("two screens", () => {
  /** Both know revision 1; the other one saved a set since, and this one another. */
  async function collide() {
    start(ME, fresh());
    await syncAll(ME);
    server.saveElsewhere("s1", (s) => ({ ...s, name: "Del otro" }));
    edit(ME, "s1", mark(0));
    await syncAll(ME);
  }

  it("stops and changes nothing until someone chooses", async () => {
    await collide();
    expect(readEntry(ME, "s1")!.problem).toBe("changed");
    edit(ME, "s1", mark(1));
    const puts = server.puts;
    await syncAll(ME);
    expect(server.puts).toBe(puts);
    expect(server.sessions.get("s1")!.name).toBe("Del otro");
    expect(readEntry(ME, "s1")!.session.lines[0].sets.map((s) => s.done)).toEqual([true, true, false]);
  });

  it("keeps this device's when chosen", async () => {
    await collide();
    await keepMine(ME, "s1");
    expect(server.sessions.get("s1")).toMatchObject({ name: "Empuje", revision: 3 });
    expect(doneOf()).toBe(1);
    expect(readEntry(ME, "s1")).toMatchObject({ problem: null, revision: 3 });
  });

  it("takes the other's when chosen", async () => {
    await collide();
    await takeTheirs(ME, "s1");
    expect(readEntry(ME, "s1")).toMatchObject({ problem: null, revision: 2, dirty: false });
    expect(readEntry(ME, "s1")!.session.name).toBe("Del otro");
  });

  it("still asks when the choice cannot reach the API", async () => {
    await collide();
    server.offline = true;
    await expect(keepMine(ME, "s1")).rejects.toThrow();
    await expect(takeTheirs(ME, "s1")).rejects.toThrow();
    expect(readEntry(ME, "s1")!.problem).toBe("changed");
  });

  it("brings the newer one when there is nothing unsent here", async () => {
    start(ME, fresh());
    await syncAll(ME);
    server.saveElsewhere("s1", (s) => ({ ...s, name: "Del otro" }));
    await refresh(ME, "s1");
    expect(readEntry(ME, "s1")!.session.name).toBe("Del otro");
    edit(ME, "s1", mark(0));
    server.saveElsewhere("s1", (s) => ({ ...s, name: "Otra vez" }));
    await refresh(ME, "s1");
    expect(readEntry(ME, "s1")!.session.name).toBe("Del otro");
  });

  it("asks before giving up, or bringing back, one deleted elsewhere", async () => {
    start(ME, fresh());
    await syncAll(ME);
    server.sessions.delete("s1");
    edit(ME, "s1", mark(0));
    await syncAll(ME);
    expect(readEntry(ME, "s1")!.problem).toBe("gone");
    await keepMine(ME, "s1");
    expect(doneOf()).toBe(1);
    expect(readEntry(ME, "s1")!.problem).toBeNull();
  });

  it("waits for another open session to end, and tries again", async () => {
    server.sessions.set("other", apiSession({ id: "other" }));
    start(ME, fresh());
    await syncAll(ME);
    expect(readEntry(ME, "s1")!.problem).toBe("in_progress");
    server.sessions.delete("other");
    await syncAll(ME);
    expect(readEntry(ME, "s1")!.problem).toBeNull();
    expect(server.sessions.has("s1")).toBe(true);
  });
});

describe("deleting", () => {
  it("removes it here and there", async () => {
    start(ME, fresh());
    await syncAll(ME);
    await removeSession(ME, "s1");
    expect(server.sessions.size).toBe(0);
    expect(stored()).toEqual([]);
  });

  it("needs nobody for one that never left the device", async () => {
    server.offline = true;
    start(ME, fresh());
    await removeSession(ME, "s1");
    expect(entriesOf(ME)).toEqual([]);
  });

  it("keeps it when the API did not answer", async () => {
    adopt(ME, apiSession({ exercises: [apiLine({ sets: [apiSet()] })] }));
    server.offline = true;
    await expect(removeSession(ME, "s1")).rejects.toThrow();
    expect(readEntry(ME, "s1")).toBeDefined();
  });
});

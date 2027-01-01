import { vi } from "vitest";

import { excerptOf, type Area, type Note } from "@/lib/notes/notes";

export const note = (id: string, title: string, more: Partial<Note> = {}): Note => ({
  id, title, body: "", area_id: null, group_name: null, pinned: false,
  edited_at: "2027-01-01T15:00:00Z", ...more,
});
export const area = (id: string, name: string, icon = "book"): Area => ({ id, name, icon });

const problem = (type: string, status: number) => Response.json({ type, title: type, status }, { status });

/** The API of the notes, in memory, behind `fetch`. */
export function notesServer(notes: Note[] = [], areas: Area[] = []) {
  const state = {
    notes, areas, fail: false, offline: false,
    calls: [] as { method: string; path: string; body: Record<string, unknown> }[],
  };
  let clock = Date.parse("2027-01-01T16:00:00Z");
  const later = () => new Date((clock += 1_000)).toISOString();
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (state.offline) throw new TypeError("Failed to fetch");
    const [path, query] = url.replace("/api/proxy/me/hub", "").split("?");
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (method !== "GET") state.calls.push({ method, path, body });
    if (state.fail) return problem("internal_error", 500);
    const [, kind, id] = path.split("/");
    if (kind === "areas") {
      if (method === "GET") return Response.json(state.areas);
      if (method === "POST") {
        const saved = area(`area-${state.areas.length + 1}`, body.name, body.icon);
        state.areas = [...state.areas, saved];
        return Response.json(saved, { status: 201 });
      }
      if (method === "DELETE") {
        state.areas = state.areas.filter((one) => one.id !== id);
        state.notes = state.notes.map((one) =>
          one.area_id === id ? { ...one, area_id: null, group_name: null } : one);
        return new Response(null, { status: 204 });
      }
      state.areas = state.areas.map((one) => (one.id === id ? { ...one, ...body } : one));
      return Response.json(state.areas.find((one) => one.id === id));
    }
    if (!id && method === "GET") {
      const wanted = new URLSearchParams(query).get("q")?.toLowerCase() ?? "";
      return Response.json(
        state.notes
          .filter(({ title, body: text }) => `${title} ${text}`.toLowerCase().includes(wanted))
          .map(({ body: text, ...one }) => ({ ...one, excerpt: excerptOf(text) })),
      );
    }
    if (method === "POST") {
      const saved = state.notes.find((one) => one.id === body.id)
        ?? note(body.id, "", { ...body, edited_at: later() });
      state.notes = [saved, ...state.notes.filter((one) => one.id !== saved.id)];
      return Response.json(saved, { status: 201 });
    }
    const found = state.notes.find((one) => one.id === id);
    if (!found) return problem("not_found", 404);
    if (method === "GET") return Response.json(found);
    if (method === "DELETE") {
      state.notes = state.notes.filter((one) => one.id !== id);
      return new Response(null, { status: 204 });
    }
    const { edited_at, ...fields } = body;
    if (edited_at && edited_at !== found.edited_at) return problem("note_changed", 409);
    const saved = { ...found, ...fields, edited_at: edited_at ? later() : found.edited_at };
    state.notes = state.notes.map((one) => (one.id === id ? saved : one));
    return Response.json(saved);
  });
  return state;
}

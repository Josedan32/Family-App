import { vi } from "vitest";

import { emptyDoc, excerptOf, pagesIn, withoutPages, withPages, type Doc } from "@/lib/notes/document";
import { NoteTree, type Area, type Note, type NoteRow } from "@/lib/notes/notes";

/** A line of text, and then the blocks of these pages. */
export const textDoc = (text: string, ...pages: string[]): Doc => ({
  type: "doc", attrs: { version: 1 },
  content: [
    { type: "paragraph", content: [{ type: "text", text }] },
    ...pages.map((id) => ({ type: "pageBlock", attrs: { id } })),
    { type: "paragraph" },
  ],
});
export const note = (id: string, title: string, more: Partial<Note> = {}): Note => ({
  id, title, icon: null, content: emptyDoc(), parent_id: null, area_id: null, position: 0,
  pinned: false, edited_at: "2027-01-01T15:00:00Z", ...more,
});
export const area = (id: string, name: string, icon = "book"): Area => ({ id, name, icon });

const problem = (type: string, status: number) => Response.json({ type, title: type, status }, { status });

/** The API of the notes, in memory, behind `fetch`. */
export function notesServer(notes: Note[] = [], areas: Area[] = []) {
  const state = {
    notes, areas, trash: [] as Note[], fail: false, offline: false,
    calls: [] as { method: string; path: string; body: Record<string, unknown> }[],
  };
  let clock = Date.parse("2027-01-01T16:00:00Z");
  const later = () => new Date((clock += 1_000)).toISOString();
  const find = (id: unknown) => state.notes.find((one) => one.id === id);
  const row = ({ content, ...one }: Note): NoteRow => ({ ...one, excerpt: excerptOf(content) });
  const branch = (id: string, from = state.notes) => [
    id, ...new NoteTree(from.map(row)).below(id).map((one) => one.id),
  ];
  const change = (id: string, fields: Partial<Note>) => {
    state.notes = state.notes.map((one) => (one.id === id ? { ...one, ...fields } : one));
    return find(id)!;
  };
  /** The text of a parent without the block of a page, or with it. */
  const block = (parent: string | null, id: string, there: boolean): Note[] => {
    const found = find(parent);
    if (!found || pagesIn(found.content).includes(id) === there) return [];
    const content = there ? withPages(found.content, [id], emptyDoc()) : withoutPages(found.content, [id]);
    return [change(found.id, { content, edited_at: later() })];
  };
  const toTrash = (id: string) => {
    const gone = branch(id);
    state.trash.push(...state.notes.filter((one) => gone.includes(one.id)));
    state.notes = state.notes.filter((one) => !gone.includes(one.id));
  };
  const back = (id: string) => {
    const gone = branch(id, state.trash);
    state.notes.push(...state.trash.filter((one) => gone.includes(one.id)));
    state.trash = state.trash.filter((one) => !gone.includes(one.id));
  };

  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (state.offline) throw new TypeError("Failed to fetch");
    const [path, query] = url.replace("/api/proxy/me/hub", "").split("?");
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (method !== "GET") state.calls.push({ method, path, body });
    if (state.fail) return problem("internal_error", 500);
    const [, kind, id, act] = path.split("/");
    if (kind === "areas") {
      if (method === "GET") return Response.json(state.areas);
      if (method === "POST") {
        const saved = area(`area-${state.areas.length + 1}`, body.name, body.icon);
        state.areas = [...state.areas, saved];
        return Response.json(saved, { status: 201 });
      }
      if (method === "DELETE") {
        state.areas = state.areas.filter((one) => one.id !== id);
        state.notes = state.notes.map((one) => (one.area_id === id ? { ...one, area_id: null } : one));
        return new Response(null, { status: 204 });
      }
    }
    if (id === "trash") {
      return Response.json(
        state.trash
          .filter((one) => !state.trash.some(({ id: other }) => other === one.parent_id))
          .map((one) => ({
            id: one.id, title: one.title, icon: one.icon, deleted_at: "2027-01-01T16:00:00Z",
            pages_inside: branch(one.id, state.trash).length - 1,
          })),
      );
    }
    if (!id && method === "GET") {
      const wanted = new URLSearchParams(query).get("q")?.toLowerCase() ?? "";
      return Response.json(
        state.notes.map(row).filter((one) => `${one.title} ${one.excerpt}`.toLowerCase().includes(wanted)),
      );
    }
    if (!id && method === "POST") {
      const { block_in_parent, ...fields } = body;
      if (fields.parent_id && !find(fields.parent_id)) return problem("not_found", 404);
      const saved = find(body.id) ?? note(body.id, "", { ...fields, edited_at: later() });
      if (!find(body.id)) state.notes = [...state.notes, saved];
      return Response.json(
        { note: saved, parents: block_in_parent === false ? [] : block(saved.parent_id, saved.id, true) },
        { status: 201 },
      );
    }
    if (act === "restore") {
      const found = state.trash.find((one) => one.id === id);
      if (!found) return problem("not_found", 404);
      back(id);
      return Response.json({ note: find(id), parents: block(found.parent_id, id, true) });
    }
    if (act === "permanent") {
      const gone = branch(id, state.trash);
      state.trash = state.trash.filter((one) => !gone.includes(one.id));
      return new Response(null, { status: 204 });
    }
    const found = find(id);
    if (!found) return problem("not_found", 404);
    if (act === "move") {
      const parent = find(body.parent_id);
      const before = block(found.parent_id, id, false);
      change(id, { parent_id: body.parent_id, area_id: parent ? parent.area_id : body.area_id });
      return Response.json({ note: find(id), parents: [...before, ...block(body.parent_id, id, true)] });
    }
    if (act === "duplicate") {
      const copy = { ...found, id: body.id, title: `${found.title} (copia)`, edited_at: later() };
      state.notes = [...state.notes, copy];
      return Response.json({ note: copy, parents: block(copy.parent_id, copy.id, true) }, { status: 201 });
    }
    if (method === "GET") return Response.json(found);
    if (method === "DELETE") {
      toTrash(id);
      return Response.json({ note: null, parents: block(found.parent_id, id, false) });
    }
    const { edited_at, ...fields } = body;
    if (edited_at && edited_at !== found.edited_at) return problem("note_changed", 409);
    if (fields.content) {
      const kept = pagesIn(fields.content);
      for (const gone of pagesIn(found.content)) if (!kept.includes(gone)) toTrash(gone);
      for (const one of kept) if (!find(one)) back(one);
    }
    return Response.json(change(id, { ...fields, edited_at: edited_at ? later() : found.edited_at }));
  });
  return state;
}

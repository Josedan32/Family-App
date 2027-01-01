import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useSyncExternalStore } from "react";

import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { newId } from "@/lib/newId";
import { NoteDraft, type NoteWire } from "@/lib/notes/draft";
import {
  BODY_MAX, excerptOf,
  type Area, type Note, type NoteRow, type NoteSummary, type Place, type Written,
} from "@/lib/notes/notes";
import { dismissToast, pushToast } from "@/lib/toast";

const NOTES = "/me/hub/notes";
const AREAS = "/me/hub/areas";
const LIST = ["notes", "list"];
const AREA_LIST = ["areas"];
const noteKey = (id: string) => ["notes", "note", id];
/** One notice at a time: what the one before held back is done when it goes. */
const NOTICE = "notes";
/** A request that outlives its page cannot carry more than 64 KB. */
const KEEPALIVE_MAX = 60_000;
/** What the screen of the note already says. */
const SAID_ON_SCREEN = ["note_changed", "not_found", "unavailable"];

const isGone = (error: unknown) => error instanceof ApiError && error.type === "not_found";

function send<T>(path: string, method: string, fields: object, leaving = false): Promise<T> {
  const body = JSON.stringify(fields);
  return clientFetch<T>(
    path,
    { method, body, keepalive: leaving && new Blob([body]).size < KEEPALIVE_MAX },
    { quietOn: SAID_ON_SCREEN },
  );
}

async function checkLength({ body }: Partial<Written>) {
  if (body === undefined || body.length <= BODY_MAX) return;
  const title = "La nota pasó de 100.000 caracteres. Divídela en dos para guardarla.";
  pushToast({ message: title, type: "danger", key: `${NOTICE}-long` });
  throw new ApiError({ type: "too_long", title, status: 422 });
}

const wire: NoteWire = {
  create: async (fields, leaving) => {
    await checkLength(fields);
    return send<Note>(NOTES, "POST", fields, leaving);
  },
  write: async (id, fields, leaving) => {
    await checkLength(fields);
    return send<Note>(`${NOTES}/${id}`, "PATCH", fields, leaving);
  },
  place: (id, fields) => send<Note>(`${NOTES}/${id}`, "PATCH", fields),
  read: (id) => clientFetch<Note>(`${NOTES}/${id}`, undefined, { quiet: true }),
};

const summaryOf = ({ body, ...note }: Note): NoteSummary => ({ ...note, excerpt: excerptOf(body) });

interface Leaving {
  path: string;
  sent?: boolean;
}

/**
 * The notes being written and what is on its way out, which the API does not
 * know of yet. One for each query client, so it goes with the session.
 */
class NoteStore {
  drafts = new Map<string, NoteDraft>();
  /** Taken off the screen, but not deleted: each waits for its notice to close. */
  leaving = new Map<string, Leaving>();
  version = 0;
  private listeners = new Set<() => void>();

  constructor(private client: QueryClient) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  tell() {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  private onDraft = (draft: NoteDraft, saved?: Note) => {
    if (saved) {
      this.client.setQueryData(noteKey(saved.id), saved);
      this.paintNotes((notes) => {
        const row = summaryOf(saved);
        return notes.some(({ id }) => id === saved.id)
          ? notes.map((one) => (one.id === saved.id ? row : one))
          : [row, ...notes];
      });
    }
    if (!draft.onScreen && !draft.unsaved) this.drafts.delete(draft.id);
    if (!draft.onScreen && draft.state === "failed" && !this.leaving.has(draft.id)) {
      pushToast({
        message: "Una nota quedó sin guardar. Ábrela para reintentar.",
        type: "danger",
        key: `${NOTICE}-failed`,
      });
    }
    this.tell();
  };

  paintNotes(update: (notes: NoteSummary[]) => NoteSummary[]) {
    this.client.setQueryData<NoteSummary[]>(LIST, (notes) => notes && update(notes));
  }
  paintAreas(update: (areas: Area[]) => Area[]) {
    this.client.setQueryData<Area[]>(AREA_LIST, (areas) => areas && update(areas));
  }

  /** The one being written already, or the same note ready to be. */
  draftOf(note: Note): NoteDraft {
    return this.drafts.get(note.id) ?? new NoteDraft(note.id, note, note, wire, this.onDraft);
  }

  start(place: Partial<Place>, written?: Written): NoteDraft {
    const draft = new NoteDraft(
      newId(), null, { area_id: null, group_name: null, pinned: false, ...place },
      wire, this.onDraft, written,
    );
    this.drafts.set(draft.id, draft);
    return draft;
  }

  show(draft: NoteDraft, reader: () => Written) {
    this.drafts.set(draft.id, draft);
    draft.attach(reader);
  }

  /** Its text is no longer wanted. */
  drop(id: string) {
    this.drafts.delete(id);
    this.tell();
  }

  flush(leaving = false) {
    for (const draft of this.drafts.values()) void draft.flush(leaving);
  }
}

const stores = new WeakMap<QueryClient, NoteStore>();

export function useNoteStore(): NoteStore {
  const client = useQueryClient();
  let store = stores.get(client);
  if (!store) stores.set(client, (store = new NoteStore(client)));
  useSyncExternalStore(store.subscribe, () => store.version, () => 0);
  return store;
}

/** What the person has, with what is being written and without what is leaving. */
export function useNotes() {
  const store = useNoteStore();
  const notes = useQuery({
    queryKey: LIST, queryFn: () => clientFetch<NoteSummary[]>(NOTES, undefined, { quiet: true }),
  });
  const areas = useQuery({
    queryKey: AREA_LIST, queryFn: () => clientFetch<Area[]>(AREAS, undefined, { quiet: true }),
  });
  const { version } = store;
  const shown = useMemo(() => {
    void version;
    return notes.data && areas.data ? visible(store, notes.data, areas.data) : undefined;
  }, [store, version, notes.data, areas.data]);
  return {
    data: shown,
    isError: notes.isError || areas.isError,
    retry: () => {
      void notes.refetch();
      void areas.refetch();
    },
  };
}

/** What was in an area that is gone is in none. */
const withoutArea = <T extends Pick<NoteRow, "area_id" | "group_name">>(
  note: T, isGoneArea: (id: string) => boolean,
): T =>
  note.area_id && isGoneArea(note.area_id) ? { ...note, area_id: null, group_name: null } : note;

function visible(store: NoteStore, notes: NoteSummary[], areas: Area[]) {
  const { drafts, leaving } = store;
  const known = new Set(notes.map(({ id }) => id));
  const written = (draft: NoteDraft, row: NoteSummary): NoteRow => {
    const { title, body } = draft.unsaved ? draft.written : { title: row.title, body: null };
    return {
      ...row, ...draft.placed, id: row.id, title,
      excerpt: body === null ? row.excerpt : excerptOf(body),
      edited_at: draft.unsaved ? new Date().toISOString() : row.edited_at,
      unsaved: draft.state === "failed" || draft.state === "changed",
    };
  };
  const rows: NoteRow[] = [
    ...[...drafts.values()]
      .filter((draft) => !known.has(draft.id) && draft.unsaved)
      .map((draft) =>
        written(draft, { id: draft.id, title: "", excerpt: "", ...draft.placed, edited_at: "" })),
    ...notes.map((row) => {
      const draft = drafts.get(row.id);
      return draft ? written(draft, row) : row;
    }),
  ];
  const left = areas.filter(({ id }) => !leaving.has(id));
  const live = new Set(left.map(({ id }) => id));
  return {
    notes: rows
      .filter(({ id }) => !leaving.has(id))
      .map((row) => withoutArea(row, (area) => !live.has(area))),
    areas: left,
  };
}

/** The note to write on: the one being written, or what the API has. */
export function useNoteDraft(id: string | null) {
  const store = useNoteStore();
  const known = id ? store.drafts.get(id) : undefined;
  const isNew = known !== undefined && !known.exists;
  const query = useQuery({
    queryKey: noteKey(id ?? ""),
    queryFn: () => wire.read(id!),
    enabled: id !== null && !isNew && !store.leaving.has(id),
    retry: (count, error) => !isGone(error) && count < 2,
  });
  const note = query.data;
  const draft = useMemo(
    () => known ?? (note && note.id === id ? store.draftOf(note) : undefined),
    [known, note, id, store],
  );
  useEffect(() => {
    if (note && draft) draft.adopt(note);
  }, [note, draft]);
  return {
    draft,
    gone: !known && isGone(query.error),
    failed: !draft && query.isError,
    retry: () => void query.refetch(),
  };
}

export function useNoteSearch(text: string) {
  const query = text.trim();
  return useQuery({
    queryKey: ["notes", "search", query],
    queryFn: () =>
      clientFetch<NoteSummary[]>(
        `${NOTES}?${new URLSearchParams({ q: query })}`, undefined, { quiet: true },
      ),
    enabled: query !== "",
    placeholderData: (before) => before,
  });
}

export function useNoteChanges() {
  const client = useQueryClient();
  const store = useNoteStore();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: LIST });
    void client.invalidateQueries({ queryKey: AREA_LIST });
  };
  const notSaved = (error: unknown) => {
    // The rest were already announced by clientFetch.
    if (error instanceof ApiError && !SAID_ON_SCREEN.includes(error.type)) return;
    pushToast({
      message: isGone(error)
        ? "Ya no está: se borró en otra pantalla."
        : "No se guardó. Revisa tu conexión e inténtalo de nuevo.",
      type: "danger",
    });
  };

  /** Off the screen now, and deleted when its notice closes without undoing. */
  function holdRemoval(
    id: string, path: string, message: string, act: () => Promise<void>, onUndo: () => void,
  ) {
    store.leaving.set(id, { path });
    store.tell();
    pushToast({
      message,
      key: NOTICE,
      action: {
        label: "Deshacer",
        run: () => {
          store.leaving.delete(id);
          store.tell();
          onUndo();
        },
      },
      onClose: () => {
        const held = store.leaving.get(id);
        if (!held || held.sent) return;
        held.sent = true;
        act()
          .catch(notSaved)
          .finally(() => {
            store.leaving.delete(id);
            store.tell();
            refresh();
          });
      },
    });
  }

  const remove = (path: string) =>
    clientFetch<void>(path, { method: "DELETE" }, { quietOn: SAID_ON_SCREEN }).catch((error) => {
      if (!isGone(error)) throw error;
    });

  return {
    start: (place: Partial<Place>, written?: Written) => store.start(place, written),

    /** Moving and pinning show at the touch, and come back if they were not saved. */
    async place(draft: NoteDraft, fields: Partial<Place>) {
      try {
        await draft.place(fields);
      } catch (error) {
        notSaved(error);
        throw error;
      }
    },

    async createArea(fields: Pick<Area, "name" | "icon">) {
      try {
        const saved = await send<Area>(AREAS, "POST", fields);
        store.paintAreas((areas) => [...areas, saved]);
        return saved;
      } catch (error) {
        notSaved(error);
        throw error;
      }
    },

    async editArea({ id }: Area, fields: Pick<Area, "name" | "icon">) {
      try {
        const saved = await send<Area>(`${AREAS}/${id}`, "PATCH", fields);
        store.paintAreas((areas) => areas.map((area) => (area.id === id ? saved : area)));
      } catch (error) {
        notSaved(error);
        throw error;
      }
    },

    /** What is written goes to a note of its own, and the other version stays as it is. */
    saveApart(draft: NoteDraft) {
      const fresh = store.start(draft.placed, draft.written);
      fresh.touch();
      if (draft.other) draft.takeOther();
      else this.forget(draft.id);
      return fresh;
    },

    /** Another screen deleted it already. */
    forget(id: string) {
      store.drop(id);
      store.paintNotes((notes) => notes.filter((note) => note.id !== id));
      client.removeQueries({ queryKey: noteKey(id) });
    },

    removeNote(id: string, onUndo: () => void) {
      const draft = store.drafts.get(id);
      holdRemoval(
        id, `${NOTES}/${id}`, "Nota borrada",
        async () => {
          await draft?.settled();
          // Written without a connection, and never created.
          if (!draft || draft.exists) await remove(`${NOTES}/${id}`);
          this.forget(id);
        },
        onUndo,
      );
    },

    removeArea({ id }: Area, onUndo: () => void) {
      holdRemoval(
        id, `${AREAS}/${id}`, "Área borrada. Sus notas siguen en Sin área",
        async () => {
          await remove(`${AREAS}/${id}`);
          store.paintNotes((notes) => 
            notes.map((note) => withoutArea(note, (area) => area === id)));
          store.paintAreas((areas) => areas.filter((area) => area.id !== id));
          client.removeQueries({ queryKey: ["notes", "note"], type: "inactive" });
        },
        onUndo,
      );
    },
  };
}

/** Saves what is waiting when the page goes to the background or is closed. */
export function useSaveOnLeaving() {
  const store = useNoteStore();
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") store.flush(true);
    };
    const onOnline = () => store.flush();
    const onPageHide = () => {
      store.flush(true);
      // Straight away: there may be no later.
      for (const [id, one] of store.leaving) {
        if (one.sent) continue;
        one.sent = true;
        void fetch(`/api/proxy${one.path}`, { method: "DELETE", keepalive: true })
          .catch(() => undefined)
          // Unless the page comes back as it was.
          .finally(() => store.leaving.delete(id));
      }
    };
    const onUnload = (event: BeforeUnloadEvent) => {
      store.flush(true);
      if ([...store.drafts.values()].some((draft) => draft.unsaved)) event.preventDefault();
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onUnload);
      dismissToast(NOTICE);
    };
  }, [store]);
}

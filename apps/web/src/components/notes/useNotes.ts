import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useSyncExternalStore } from "react";

import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { newId } from "@/lib/newId";
import { excerptOf, pagesAsMentions, pagesIn } from "@/lib/notes/document";
import { NoteDraft, type NoteWire } from "@/lib/notes/draft";
import {
  NoteTree, pageCount,
  type Area, type Note, type NoteRow, type NoteSummary, type Place, type TrashedNote,
  type TreeChange, type Written,
} from "@/lib/notes/notes";
import { dismissToast, pushToast } from "@/lib/toast";

const NOTES = "/me/hub/notes";
const AREAS = "/me/hub/areas";
const LIST = ["notes", "list"];
const TRASH = ["notes", "trash"];
const AREA_LIST = ["areas"];
const noteKey = (id: string) => ["notes", "note", id];
/** One notice at a time: what the one before held back is done when it goes. */
const NOTICE = "notes";
/** A request that outlives its page cannot carry more than 64 KB. */
const KEEPALIVE_MAX = 60_000;
/** What the screen of the page already says, or settles by itself. */
const SAID_ON_SCREEN = ["note_changed", "not_found", "unavailable", "page_not_inside", "note_too_long"];

const isGone = (error: unknown) => error instanceof ApiError && error.type === "not_found";

/** Something written could not be saved, so what came after it was not done. */
class NotSavedError extends Error {}

async function send<T>(path: string, method: string, fields?: object, leaving = false): Promise<T> {
  const body = fields && JSON.stringify(fields);
  const keepalive = leaving && new Blob([body ?? ""]).size < KEEPALIVE_MAX;
  try {
    return await clientFetch<T>(path, { method, body, keepalive }, { quietOn: SAID_ON_SCREEN });
  } catch (error) {
    if (error instanceof ApiError && error.type === "note_too_long") {
      pushToast({ message: error.message, type: "danger", key: `${NOTICE}-long` });
    }
    throw error;
  }
}
const readNote = (id: string) => clientFetch<Note>(`${NOTES}/${id}`, undefined, { quiet: true });
const readList = () => clientFetch<NoteSummary[]>(NOTES, undefined, { quiet: true });

const summaryOf = ({ content, ...note }: Note): NoteSummary => ({ ...note, excerpt: excerptOf(content) });

export interface Spot extends Place {
  /** Counting the other ones there. Without it, it goes last. */
  position?: number;
}

/** The list with a page, and all that is inside, in another place. */
function moved(rows: NoteSummary[], id: string, to: Spot): NoteSummary[] {
  const tree = new NoteTree(rows);
  const page = tree.get(id);
  if (!page) return rows;
  const area_id = to.parent_id ? (tree.get(to.parent_id)?.area_id ?? null) : to.area_id;
  const branch = new Set([id, ...tree.below(id).map((one) => one.id)]);
  const rest = rows.filter((one) => one.id !== id).map((one) => (branch.has(one.id) ? { ...one, area_id } : one));
  const there = (to.parent_id ? tree.inside(to.parent_id) : tree.top(area_id)).filter((one) => one.id !== id);
  const next = to.position === undefined ? undefined : there[to.position];
  const at = next ? rest.findIndex((one) => one.id === next.id) : rest.length;
  return [...rest.slice(0, at), { ...page, parent_id: to.parent_id, area_id }, ...rest.slice(at)];
}

/**
 * The pages being written and what the tree is changing. One for each query
 * client, so it goes with the session.
 */
class NoteStore {
  drafts = new Map<string, NoteDraft>();
  /** Areas taken off the screen, but not deleted: each waits for its notice to close. */
  leaving = new Map<string, { path: string; sent?: boolean }>();
  version = 0;
  private listeners = new Set<() => void>();
  /** Created from the text of their parent, which writes their block itself. */
  private inText = new Set<string>();
  /** One change of the tree at a time. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private client: QueryClient) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  tell = () => {
    this.version++;
    for (const listener of this.listeners) listener();
  };

  private wire: NoteWire = {
    create: async (fields, leaving) => {
      const { id, parent_id } = fields;
      const block_in_parent = !this.inText.has(id);
      const parent = parent_id ? this.drafts.get(parent_id) : undefined;
      if (parent && !(await parent.created())) throw new NotSavedError();
      const post = async () => {
        const made = await send<TreeChange>(NOTES, "POST", { ...fields, block_in_parent }, leaving);
        // Sent twice, it does not say how its parent was left.
        if (!parent || !block_in_parent || made.parents.length) return made;
        return { ...made, parents: [await readNote(parent.id)] };
      };
      const { note } = parent && block_in_parent ? await this.change([parent.id], post) : await post();
      return note!;
    },
    write: async (id, fields, leaving) => {
      for (const page of fields.content ? pagesIn(fields.content) : []) {
        const child = this.drafts.get(page);
        if (child && !(await child.created())) throw new NotSavedError();
      }
      return send<Note>(`${NOTES}/${id}`, "PATCH", fields, leaving);
    },
    read: readNote,
    strays: async (id, pages) => {
      const rows = await readList();
      this.client.setQueryData(LIST, rows);
      return pages.filter((page) => !rows.some((row) => row.id === page && row.parent_id === id));
    },
  };

  private onDraft = (draft: NoteDraft, saved?: Note) => {
    if (saved) this.keep(saved);
    if (!draft.onScreen && !draft.unsaved) this.drafts.delete(draft.id);
    if (!draft.onScreen && (draft.state === "failed" || draft.state === "changed")) {
      pushToast({
        message: "Una página quedó sin guardar. Ábrela para reintentar.",
        type: "danger",
        key: `${NOTICE}-failed`,
      });
    }
    this.tell();
  };

  /** What the API has of a page now. */
  private keep(saved: Note) {
    const before = this.client.getQueryData<Note>(noteKey(saved.id));
    this.client.setQueryData(noteKey(saved.id), saved);
    this.paintNotes((notes) => {
      const row = summaryOf(saved);
      return notes.some(({ id }) => id === saved.id)
        ? notes.map((one) => (one.id === saved.id ? row : one))
        : [...notes, row];
    });
    // Its text sent pages to the trash, or brought them back.
    if (before && String(pagesIn(before.content).sort()) !== String(pagesIn(saved.content).sort())) {
      this.refresh();
    }
  }

  refresh() {
    void this.client.invalidateQueries({ queryKey: LIST });
    void this.client.invalidateQueries({ queryKey: TRASH });
  }

  paintNotes(update: (notes: NoteSummary[]) => NoteSummary[]) {
    this.client.setQueryData<NoteSummary[]>(LIST, (notes) => notes && update(notes));
  }
  paintAreas(update: (areas: Area[]) => Area[]) {
    this.client.setQueryData<Area[]>(AREA_LIST, (areas) => areas && update(areas));
  }

  /** The one being written already, or the same page ready to be. */
  draftOf(note: Note): NoteDraft {
    return this.drafts.get(note.id) ?? new NoteDraft(note.id, note, note, this.wire, this.onDraft);
  }

  /** A page of its own from now on. `inText`: the one that creates it writes its block. */
  start(place: Place, { inText = false, written }: { inText?: boolean; written?: Written } = {}) {
    const { parent_id, area_id } = place;
    const draft = new NoteDraft(newId(), null, { parent_id, area_id }, this.wire, this.onDraft, written);
    if (inText) this.inText.add(draft.id);
    this.drafts.set(draft.id, draft);
    draft.create();
    return draft;
  }

  show(draft: NoteDraft) {
    this.drafts.set(draft.id, draft);
  }

  /** Nothing of these is sent again. */
  drop(ids: string[]) {
    for (const id of ids) {
      this.drafts.get(id)?.close();
      this.drafts.delete(id);
      this.client.removeQueries({ queryKey: noteKey(id) });
    }
    this.tell();
  }

  flush(leaving = false) {
    for (const draft of this.drafts.values()) void draft.flush(leaving);
  }

  /**
   * Changes the tree once what is written on those pages is saved, and keeps
   * them from saving meanwhile: the API changes their text too.
   */
  change(
    ids: (string | null | undefined)[],
    request: () => Promise<TreeChange>,
    paint?: (rows: NoteSummary[]) => NoteSummary[],
  ): Promise<TreeChange> {
    const before = this.client.getQueryData<NoteSummary[]>(LIST);
    if (paint) this.paintNotes(paint);
    const turn = this.queue.then(async () => {
      const drafts = [...new Set(ids)].flatMap((id) => (id ? (this.drafts.get(id) ?? []) : []));
      const saved = await Promise.all(drafts.map((draft) => draft.settled()));
      if (saved.includes(false)) throw new NotSavedError();
      const letGo = await Promise.all(drafts.map((draft) => draft.hold()));
      try {
        const answer = await request();
        for (const parent of answer.parents) {
          this.keep(parent);
          this.drafts.get(parent.id)?.rebase(parent);
        }
        if (answer.note) this.keep(answer.note);
        this.refresh();
        return answer;
      } finally {
        for (const go of letGo) go();
      }
    });
    this.queue = turn.catch(() => {
      if (paint) this.client.setQueryData(LIST, before);
      this.refresh();
    });
    return turn;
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
  const notes = useQuery({ queryKey: LIST, queryFn: readList });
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

function visible({ drafts, leaving }: NoteStore, notes: NoteSummary[], areas: Area[]) {
  const known = new Set(notes.map(({ id }) => id));
  const written = (draft: NoteDraft, row: NoteSummary): NoteRow => {
    if (!draft.unsaved) return row;
    const { title, icon, content } = draft.written;
    return {
      ...row, title, icon, excerpt: excerptOf(content),
      unsaved: draft.state === "failed" || draft.state === "changed",
    };
  };
  const left = areas.filter(({ id }) => !leaving.has(id));
  const live = new Set(left.map(({ id }) => id));
  const all = new NoteTree([
    ...notes.map((row) => {
      const draft = drafts.get(row.id);
      return draft ? written(draft, row) : row;
    }),
    ...[...drafts.values()]
      .filter((draft) => !known.has(draft.id) && !draft.exists)
      .map((draft) => written(draft, {
        id: draft.id, title: "", icon: null, excerpt: "", ...draft.placed,
        position: 0, pinned: false, edited_at: new Date().toISOString(),
      })),
  ].map((row) => (row.area_id && !live.has(row.area_id) ? { ...row, area_id: null } : row)));
  const gone = new Set(
    [...drafts.values()].flatMap((draft) => draft.takenAway)
      .filter((id) => all.get(id) && drafts.has(all.get(id)!.parent_id ?? ""))
      .flatMap((id) => [id, ...all.below(id).map((one) => one.id)]),
  );
  const tree = gone.size ? new NoteTree(all.notes.filter(({ id }) => !gone.has(id))) : all;
  return { tree, areas: left };
}

/** The page to write on: the one being written, or what the API has. */
export function useNoteDraft(id: string | null) {
  const store = useNoteStore();
  const known = id ? store.drafts.get(id) : undefined;
  const isNew = known !== undefined && !known.exists;
  const query = useQuery({
    queryKey: noteKey(id ?? ""),
    queryFn: () => readNote(id!),
    enabled: id !== null && !isNew,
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

export function useTrash(open: boolean) {
  return useQuery({
    queryKey: TRASH,
    queryFn: () => clientFetch<TrashedNote[]>(`${NOTES}/trash`, undefined, { quiet: true }),
    enabled: open,
    staleTime: 0,
  });
}

export function useNoteChanges() {
  const client = useQueryClient();
  const store = useNoteStore();
  const tree = () => new NoteTree(client.getQueryData<NoteSummary[]>(LIST) ?? []);

  function notSaved(error: unknown) {
    // The rest were already announced by clientFetch.
    if (error instanceof ApiError && !SAID_ON_SCREEN.includes(error.type)) return;
    pushToast({
      message: error instanceof NotSavedError
        ? "Hay cambios sin guardar en esa página. Guárdalos primero e inténtalo de nuevo."
        : isGone(error)
          ? "Ya no está: se borró en otra pantalla."
          : "No se guardó. Revisa tu conexión e inténtalo de nuevo.",
      type: "danger",
    });
  }
  /** False when it was not done, which the person was told. */
  const done = (work: Promise<unknown>) =>
    work.then(() => true, (error) => {
      notSaved(error);
      return false;
    });
  const notice = (message: string, undo?: () => void) =>
    pushToast({ message, key: NOTICE, action: undo && { label: "Deshacer", run: undo } });

  const move = (id: string, to: Spot) =>
    done(store.change(
      [tree().get(id)?.parent_id, to.parent_id, id],
      () => send<TreeChange>(`${NOTES}/${id}/move`, "POST", to),
      (rows) => moved(rows, id, to),
    ));

  const restore = (id: string) =>
    done(store.change(
      [...store.drafts.values()].filter((draft) => draft.onScreen).map((draft) => draft.id),
      () => send<TreeChange>(`${NOTES}/${id}/restore`, "POST"),
    ));

  return {
    start: store.start.bind(store),
    restore,

    /** Saves what is written on a page, and says whether it can be left. */
    async canLeave(id: string | null) {
      const draft = id ? store.drafts.get(id) : undefined;
      if (!draft || (await draft.settled())) return true;
      pushToast({
        message: "Esta página tiene cambios sin guardar. Guárdalos antes de seguir.",
        type: "danger",
        key: `${NOTICE}-failed`,
      });
      return false;
    },

    async move(id: string, to: Spot) {
      const now = tree();
      const page = now.get(id);
      if (!page) return false;
      const { parent_id, area_id } = page;
      const position = now.siblings(page).findIndex((one) => one.id === id);
      if (!(await move(id, to))) return false;
      notice("Página movida", () => void move(id, { parent_id, area_id, position }));
      return true;
    },

    async pin(id: string, pinned: boolean) {
      const paint = (value: boolean) =>
        store.paintNotes((notes) => notes.map((one) => (one.id === id ? { ...one, pinned: value } : one)));
      paint(pinned);
      const sent = async () => {
        if (store.drafts.get(id) && !(await store.drafts.get(id)!.created())) throw new NotSavedError();
        await send(`${NOTES}/${id}`, "PATCH", { pinned });
        store.refresh();
      };
      if (await done(sent())) notice(pinned ? "Está en Favoritas" : "Ya no está en Favoritas");
      else paint(!pinned);
    },

    /** The id of the copy, or null. */
    async duplicate(id: string) {
      const copy = newId();
      const made = store.change(
        [id, tree().get(id)?.parent_id],
        () => send<TreeChange>(`${NOTES}/${id}/duplicate`, "POST", { id: copy }),
      );
      return (await done(made)) ? copy : null;
    },

    /** To the trash, with all that is inside. */
    async remove(id: string, onUndo: () => void) {
      const now = tree();
      const branch = [id, ...now.below(id).map((one) => one.id)];
      // What it offered to undo may be of a page that is no longer there.
      dismissToast(NOTICE);
      const gone = await done(store.change(
        [...branch, now.get(id)?.parent_id],
        async () => {
          const answer = await send<TreeChange>(`${NOTES}/${id}`, "DELETE");
          store.drop(branch);
          return answer;
        },
        (rows) => rows.filter((row) => !branch.includes(row.id)),
      ));
      if (!gone) return false;
      const inside = branch.length - 1;
      notice(
        inside ? `Página y ${inside} adentro, a la papelera` : "Página a la papelera",
        () => void restore(id).then((back) => back && onUndo()),
      );
      return true;
    },

    removeForever: (id: string) =>
      done(send(`${NOTES}/${id}/permanent`, "DELETE").finally(() => store.refresh())),

    /** Their blocks were taken out of a text. `bringBack` is false once that text is not there. */
    saidRemoved(names: string[], ids: string[], bringBack: () => boolean) {
      notice(
        names.length === 1 ? `«${names[0]}» pasó a la papelera` : `${pageCount(names.length)} pasaron a la papelera`,
        () => {
          if (!bringBack()) for (const id of ids) void restore(id);
        },
      );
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

    /** Off the screen now, and deleted when its notice closes without undoing. */
    removeArea({ id }: Area, pages: number) {
      const path = `${AREAS}/${id}`;
      const bringBack = () => {
        store.leaving.delete(id);
        store.tell();
      };
      store.leaving.set(id, { path });
      store.tell();
      pushToast({
        message: pages ? `Área borrada. ${pageCount(pages)} en Sin área` : "Área borrada",
        key: NOTICE,
        action: { label: "Deshacer", run: bringBack },
        onClose: () => {
          const held = store.leaving.get(id);
          if (!held || held.sent) return;
          held.sent = true;
          send(path, "DELETE")
            .then(
              () => store.paintAreas((areas) => areas.filter((area) => area.id !== id)),
              (error) => (isGone(error) ? undefined : notSaved(error)),
            )
            .finally(() => {
              bringBack();
              store.refresh();
              void client.invalidateQueries({ queryKey: AREA_LIST });
            });
        },
      });
    },

    /** What is written goes to a page of its own, and the other version stays as it is. */
    saveApart(draft: NoteDraft, place: Place) {
      const { title, icon, content } = draft.written;
      const fresh = store.start(place, { written: { title, icon, content: pagesAsMentions(content) } });
      if (draft.other) draft.takeOther();
      else this.forget(draft.id);
      return fresh;
    },

    /** Another screen deleted it already. */
    forget(id: string) {
      store.drop([id]);
      store.refresh();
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

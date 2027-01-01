import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import type { Recorded } from "@/components/personalFinance/QuickEntry";
import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { isDone, type ListItem, type ListKind, type MemberList } from "@/lib/lists";
import { newId } from "@/lib/newId";
import { dismissToast, pushToast } from "@/lib/toast";

const LISTS = "/me/hub/lists";
const KEY = ["lists"];
const PENDING = "pending-";
/** One notice at a time: what the one before held back is done when it goes. */
const NOTICE = "lists";
/** What the API takes in one question. */
const EXCEPT_MAX = 100;
/** How many things are taken away at once when a paste is undone. */
const AT_ONCE = 6;

/** On screen, but not saved yet: it has no id to change it by. */
export const isPending = (item: ListItem) => item.id.startsWith(PENDING);

/**
 * Taken off the screen, but not deleted yet: each waits for its notice to
 * close. By id.
 */
const waiting = new Map<string, { kind: "list" | "item"; path: string; sent?: boolean }>();

const waitingFor = (kind: "list" | "item") =>
  [...waiting].filter(([, one]) => one.kind === kind).map(([id]) => id);

/** The totals come from the API, so it has to leave out what is on its way out. */
async function readLists(): Promise<MemberList[]> {
  const query = waitingFor("item").slice(0, EXCEPT_MAX).map((id) => `except=${id}`).join("&");
  const lists = await clientFetch<MemberList[]>(query ? `${LISTS}?${query}` : LISTS);
  return lists.filter(({ id }) => !waiting.has(id));
}

export const useLists = () => useQuery({ queryKey: KEY, queryFn: readLists });

type Update = (lists: MemberList[]) => MemberList[];

const inList = (listId: string, update: (items: ListItem[]) => ListItem[]): Update =>
  (lists) => lists.map((list) => (list.id === listId ? { ...list, items: update(list.items) } : list));

const putBack = <T extends { id: string }>(all: T[], one: T, at: number): T[] =>
  all.some(({ id }) => id === one.id) ? all : [...all.slice(0, at), one, ...all.slice(at)];

interface Change<Saved = unknown> {
  request: () => Promise<Saved>;
  /** What shows at the touch. */
  paint?: Update;
  /** Takes it off again, if it was not saved. */
  unpaint?: Update;
  settle?: (saved: Saved) => Update;
}

function paint(client: QueryClient, update: Update | undefined) {
  if (update) client.setQueryData<MemberList[]>(KEY, (lists) => lists && update(lists));
}

export function useListChanges() {
  const client = useQueryClient();
  const change = useMutation({
    mutationKey: KEY,
    // One after another, so undoing never gets there before what it undoes.
    scope: { id: "lists" },
    networkMode: "always",
    mutationFn: ({ request }: Change) => request(),
    onMutate: async (one) => {
      await client.cancelQueries({ queryKey: KEY });
      paint(client, one.paint);
    },
    onSuccess: (saved, { settle }) => paint(client, settle?.(saved)),
    onError: (error, one) => {
      paint(client, one.unpaint);
      // The rest were already announced by clientFetch.
      if (!(error instanceof ApiError)) {
        pushToast({
          message: "No se guardó. Revisa tu conexión e inténtalo de nuevo.", type: "danger",
        });
      }
    },
    onSettled: () => {
      if (client.isMutating({ mutationKey: KEY }) === 1) {
        void client.invalidateQueries({ queryKey: KEY });
      }
    },
  });
  const run = <Saved,>(one: Change<Saved>) => change.mutateAsync(one as Change) as Promise<Saved>;
  /** For when nobody waits for the answer: a failure has already been said. */
  const go = <Saved,>(one: Change<Saved>) => void run(one).catch(() => undefined);

  /** Off the screen now, and deleted when its notice closes without undoing. */
  function holdRemoval({
    id, kind, path, message, off, back, onUndo,
  }: {
    id: string;
    kind: "list" | "item";
    path: string;
    message: string;
    off: Update;
    back: Update;
    onUndo?: () => void;
  }) {
    const refresh = () => void client.invalidateQueries({ queryKey: KEY });
    const send = () => {
      const held = waiting.get(id);
      if (!held || held.sent) return;
      held.sent = true;
      go({
        request: () =>
          clientFetch<void>(path, { method: "DELETE" }, { quietOn: ["not_found"] })
            .catch((error: unknown) => {
              if (!(error instanceof ApiError && error.type === "not_found")) throw error;
            })
            .finally(() => waiting.delete(id)),
        unpaint: back,
      });
    };
    void client.cancelQueries({ queryKey: KEY }).then(() => {
      if (!waiting.has(id)) return;
      paint(client, off);
      refresh();
    });
    waiting.set(id, { kind, path });
    pushToast({
      message,
      key: NOTICE,
      action: {
        label: "Deshacer",
        run: () => {
          waiting.delete(id);
          paint(client, back);
          refresh();
          onUndo?.();
        },
      },
      onClose: send,
    });
  }

  const itemPath = (listId: string, itemId: string) => `${LISTS}/${listId}/items/${itemId}`;
  const patch = (listId: string, itemId: string, body: Partial<ListItem>) =>
    clientFetch<ListItem>(itemPath(listId, itemId), { method: "PATCH", body: JSON.stringify(body) });
  const withItem = (listId: string, itemId: string, fields: Partial<ListItem>): Update =>
    inList(listId, (items) =>
      items.map((item) => (item.id === itemId ? { ...item, ...fields } : item)));

  const setStatus = (list: MemberList, item: ListItem, status: ListItem["status"]) =>
    void run({
      request: () => patch(list.id, item.id, { status }),
      paint: withItem(list.id, item.id, { status }),
      unpaint: withItem(list.id, item.id, { status: item.status }),
      // What it says did not happen.
    }).catch(() => dismissToast(NOTICE));

  function removeMany(list: MemberList, ids: string[]) {
    const gone = new Set(ids);
    go({
      paint: inList(list.id, (items) => items.filter(({ id }) => !gone.has(id))),
      request: async () => {
        const left = [...ids];
        const worker = async () => {
          for (let id = left.pop(); id; id = left.pop()) {
            await clientFetch<void>(itemPath(list.id, id), { method: "DELETE" });
          }
        };
        // All of them finish before the list is read again.
        const workers = await Promise.allSettled(Array.from({ length: AT_ONCE }, worker));
        const failed = workers.find((one) => one.status === "rejected");
        if (failed) throw failed.reason;
      },
    });
  }

  return {
    /** Rejects when it was not saved, so that what was typed can come back. */
    async add(list: MemberList, names: string[]) {
      const drafts = names.map((name): ListItem => ({
        id: `${PENDING}${newId()}`, name, group_name: null, price_minor: null, priority: null,
        url: null, note: null, status: "todo", done_at: null, transaction_id: null,
        card_purchase_id: null,
      }));
      const ids = new Set(drafts.map(({ id }) => id));
      const without = inList(list.id, (items) => items.filter(({ id }) => !ids.has(id)));
      const saved = await run<ListItem[]>({
        request: () =>
          clientFetch<ListItem[]>(`${LISTS}/${list.id}/items`, {
            method: "POST", body: JSON.stringify({ items: names.map((name) => ({ name })) }),
          }),
        paint: inList(list.id, (items) => [...drafts, ...items]),
        unpaint: without,
        settle: (items) =>
          inList(list.id, (shown) =>
            shown.map((one) => items[drafts.findIndex(({ id }) => id === one.id)] ?? one)),
      });
      if (names.length > 1) {
        pushToast({
          message: `Se agregaron ${names.length}`,
          type: "success",
          key: NOTICE,
          action: {
            label: "Deshacer", run: () => removeMany(list, saved.map(({ id }) => id)),
          },
        });
      }
    },

    /** Ticks it, or takes the tick off. `onSpend` offers recording the expense. */
    toggle(list: MemberList, item: ListItem, done: string, onSpend?: () => void) {
      const now = isDone(item) ? "todo" : "done";
      setStatus(list, item, now);
      pushToast({
        message: now === "done" ? done : "Volvió a la lista",
        type: now === "done" ? "success" : "info",
        key: NOTICE,
        before: now === "done" && onSpend ? { label: "Registrar gasto", run: onSpend } : undefined,
        action: {
          label: "Deshacer", run: () => setStatus(list, { ...item, status: now }, item.status),
        },
      });
    },

    edit: (list: MemberList, item: ListItem, fields: Partial<ListItem>) =>
      run({
        request: () => patch(list.id, item.id, fields),
        settle: (saved) => withItem(list.id, item.id, saved),
      }),

    /** The expense is saved by now: this only marks the thing with it. */
    link(list: MemberList, item: ListItem, recorded: Recorded) {
      const attempt = () =>
        clientFetch<ListItem>(
          itemPath(list.id, item.id), { method: "PATCH", body: JSON.stringify(recorded) },
          { quiet: true },
        )
          .then((saved) => paint(client, withItem(list.id, item.id, saved)))
          .catch(() =>
            pushToast({
              message: "El gasto quedó guardado, pero no se marcó en la lista.",
              type: "warning",
              action: { label: "Reintentar", run: () => void attempt() },
            }))
          .finally(() => void client.invalidateQueries({ queryKey: KEY }));
      return attempt();
    },

    remove(list: MemberList, item: ListItem) {
      const at = list.items.indexOf(item);
      holdRemoval({
        id: item.id, kind: "item", path: itemPath(list.id, item.id),
        message: "Se quitó de la lista",
        off: inList(list.id, (items) => items.filter(({ id }) => id !== item.id)),
        back: inList(list.id, (items) => putBack(items, item, Math.max(at, 0))),
      });
    },

    createList: (fields: { name: string; kind: ListKind; icon: string }) =>
      run<MemberList>({
        request: () =>
          clientFetch<MemberList>(LISTS, { method: "POST", body: JSON.stringify(fields) }),
        settle: (saved) => (lists) => [...lists, saved],
      }),

    editList: (list: MemberList, fields: { name: string; icon: string }) =>
      run<MemberList>({
        request: () =>
          clientFetch<MemberList>(
            `${LISTS}/${list.id}`, { method: "PATCH", body: JSON.stringify(fields) },
          ),
        settle: () => (lists) =>
          lists.map((one) => (one.id === list.id ? { ...one, ...fields } : one)),
      }),

    removeList(list: MemberList, at: number, onUndo: () => void) {
      holdRemoval({
        id: list.id, kind: "list", path: `${LISTS}/${list.id}`, message: "Lista borrada",
        off: (lists) => lists.filter(({ id }) => id !== list.id),
        back: (lists) => putBack(lists, list, at),
        onUndo,
      });
    },
  };
}

export type ListChanges = ReturnType<typeof useListChanges>;

/** Leaving the page closes the notice, and with it goes what was waiting. */
export function useSendOnLeaving() {
  useEffect(() => {
    // Straight away, without waiting its turn: there may be no later.
    const sendNow = () => {
      for (const [id, one] of waiting) {
        if (one.sent) continue;
        one.sent = true;
        void fetch(`/api/proxy${one.path}`, { method: "DELETE", keepalive: true })
          .catch(() => undefined)
          // Unless the page comes back as it was.
          .finally(() => waiting.delete(id));
      }
    };
    window.addEventListener("pagehide", sendNow);
    return () => {
      window.removeEventListener("pagehide", sendNow);
      dismissToast(NOTICE);
    };
  }, []);
}

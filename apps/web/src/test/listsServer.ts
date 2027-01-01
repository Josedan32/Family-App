import { vi } from "vitest";

import type { ListItem, ListKind, MemberList } from "@/lib/lists";

export const item = (id: string, name: string, more: Partial<ListItem> = {}): ListItem => ({
  id, name, group_name: null, price_minor: null, priority: null, url: null, note: null,
  status: "todo", done_at: null, transaction_id: null, card_purchase_id: null, ...more,
});

/** As the API answers it: the totals are its own. */
function totalled(one: MemberList): MemberList {
  const groups = new Map<string | null, MemberList["groups"][number]>();
  for (const { group_name: name, price_minor, status } of one.items) {
    const group = groups.get(name) ?? { name, todo_minor: 0, done_minor: 0 };
    group[status === "done" ? "done_minor" : "todo_minor"] += price_minor ?? 0;
    groups.set(name, group);
  }
  const all = [...groups.values()];
  return { ...one, groups: all, to_buy_minor: all.reduce((sum, { todo_minor }) => sum + todo_minor, 0) };
}

export const list = (
  id: string, kind: ListKind, items: ListItem[] = [], more: Partial<MemberList> = {},
): MemberList =>
  totalled({
    id, name: id, kind, icon: "check", currency: "COP", to_buy_minor: 0, groups: [], items, ...more,
  });

/** The API of the lists, in memory, behind `fetch`. What is not of theirs goes to `others`. */
export function listsServer(
  lists: MemberList[] = [],
  others: (url: string, init?: RequestInit) => Response = () => Response.json([]),
) {
  const state = {
    lists, fail: false, offline: false,
    calls: [] as { method: string; path: string; body: unknown; keepalive?: boolean }[],
  };
  let next = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (state.offline) throw new TypeError("Failed to fetch");
    const [path, query] = url.replace("/api/proxy", "").split("?");
    if (!path.startsWith("/me/hub/lists")) return others(url, init);
    const method = init?.method ?? "GET";
    if (method === "GET") {
      if (state.fail) return Response.json({ type: "x", title: "No se pudo" }, { status: 500 });
      const except = new URLSearchParams(query).getAll("except");
      return Response.json(
        state.lists.map((one) =>
          totalled({ ...one, items: one.items.filter(({ id }) => !except.includes(id)) })),
      );
    }
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const [listId, , itemId] = path.replace("/me/hub/lists", "").split("/").slice(1);
    state.calls.push({ method, path: path.replace("/me/hub/lists", ""), body, keepalive: init?.keepalive });
    if (state.fail) return Response.json({ type: "x", title: "No se pudo" }, { status: 500 });
    if (!listId) {
      const saved = list(`list-${++next}`, body.kind, [], body);
      state.lists = [...state.lists, saved];
      return Response.json(saved, { status: 201 });
    }
    const change = (update: (one: MemberList) => MemberList) => {
      state.lists = state.lists.map((one) => (one.id === listId ? totalled(update(one)) : one));
    };
    if (path.endsWith("/items")) {
      const saved = body.items.map((fields: Partial<ListItem>) => item(`item-${++next}`, "", fields));
      change((one) => ({ ...one, items: [...saved, ...one.items] }));
      return Response.json(saved, { status: 201 });
    }
    if (method === "DELETE") {
      if (itemId) change((one) => ({ ...one, items: one.items.filter(({ id }) => id !== itemId) }));
      else state.lists = state.lists.filter(({ id }) => id !== listId);
      return new Response(null, { status: 204 });
    }
    if (!itemId) {
      change((one) => ({ ...one, ...body }));
      return Response.json(state.lists.find(({ id }) => id === listId));
    }
    change((one) => ({
      ...one, items: one.items.map((each) => (each.id === itemId ? { ...each, ...body } : each)),
    }));
    return Response.json(
      state.lists.find(({ id }) => id === listId)!.items.find(({ id }) => id === itemId),
    );
  });
  return state;
}

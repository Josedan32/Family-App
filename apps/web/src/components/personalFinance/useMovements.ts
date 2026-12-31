import { useQuery } from "@tanstack/react-query";

import type { Transaction } from "@/components/finance/transaction";
import { clientFetch } from "@/lib/api/client";

import { PERSONAL_FINANCE_KEY } from "./useFinanceOverview";
import { newId } from "@/lib/newId";

/** The most the API returns at once. */
const PAGE_SIZE = 200;

export interface MovementList {
  items: Transaction[];
  next_cursor: string | null;
}

/** Every month's list. */
export const MOVEMENTS_KEY = [...PERSONAL_FINANCE_KEY, "movements"] as const;

export function movementsKey(month: string) {
  return [...MOVEMENTS_KEY, month] as const;
}

/** The whole month as one list. A page that fails fails the month: never part of it. */
async function fetchMonth(month: string): Promise<MovementList> {
  const items: Transaction[] = [];
  let cursor: string | null = null;
  do {
    const after: string = cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`;
    const page: MovementList = await clientFetch<MovementList>(
      `/me/transactions?period=${month}&limit=${PAGE_SIZE}${after}`,
    );
    items.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor !== null);
  return { items, next_cursor: null };
}

export function useMovements(month: string) {
  return useQuery({
    queryKey: movementsKey(month),
    queryFn: () => fetchMonth(month),
  });
}

const UNSAVED = "unsaved-";

export function unsavedId(): string {
  return `${UNSAVED}${newId()}`;
}

/** On screen, but not confirmed by the server: there is nothing to open yet. */
export function isUnsaved(movement: Transaction): boolean {
  return movement.id.startsWith(UNSAVED);
}

/** Keeps the list newest first. */
export function withMovement(list: MovementList, movement: Transaction): MovementList {
  const at = list.items.findIndex((m) => m.occurred_on <= movement.occurred_on);
  const index = at === -1 ? list.items.length : at;
  return { ...list, items: [...list.items.slice(0, index), movement, ...list.items.slice(index)] };
}

export function withoutMovement(list: MovementList, id: string): MovementList {
  return { ...list, items: list.items.filter((m) => m.id !== id) };
}

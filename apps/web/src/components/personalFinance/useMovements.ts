import { useQuery } from "@tanstack/react-query";

import type { Transaction } from "@/components/finance/TransactionRow";
import { clientFetch } from "@/lib/api/client";

import { PERSONAL_FINANCE_KEY } from "./useFinanceOverview";

/** The most the API returns for one month. */
export const MOVEMENTS_LIMIT = 200;

export interface MovementList {
  items: Transaction[];
  next_cursor: string | null;
}

export function movementsKey(month: string) {
  return [...PERSONAL_FINANCE_KEY, "movements", month] as const;
}

export function useMovements(month: string) {
  return useQuery({
    queryKey: movementsKey(month),
    queryFn: () =>
      clientFetch<MovementList>(`/me/transactions?period=${month}&limit=${MOVEMENTS_LIMIT}`),
  });
}

const UNSAVED = "unsaved-";

export function unsavedId(): string {
  return `${UNSAVED}${crypto.randomUUID()}`;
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

import type { CreditCard, CreditCardSummary } from "@/lib/creditCards";

export type MemberCardsState =
  | { state: "detail"; cards: CreditCard[] }
  | { state: "summary"; summary: CreditCardSummary }
  | { state: "private" };

/** `null` is a denial; the body's shape says which of the other two was granted. */
export function toMemberCardsState(
  result: CreditCard[] | CreditCardSummary | null,
): MemberCardsState {
  if (result === null) return { state: "private" };
  if (Array.isArray(result)) return { state: "detail", cards: result };
  return { state: "summary", summary: result };
}

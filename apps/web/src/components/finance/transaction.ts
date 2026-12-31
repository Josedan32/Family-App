export interface Transaction {
  id: string;
  kind: "income" | "expense";
  categories: { id: string; name: string }[];
  amount_minor: number;
  currency: string;
  occurred_on: string;
  name: string | null;
  note: string | null;
  source: string;
  is_recurring: boolean;
  frequency: string | null;
  payment_method: string;
  /** Only on the member's own: the rule it came from, while that rule exists. */
  recurring_rule_id?: string | null;
  /** The date of the rule it was created for. Stays when the rule is deleted. */
  recurring_on?: string | null;
}

/** Not `is_recurring`: many were marked by hand and nothing creates them. */
export function comesFromRule(transaction: Transaction): boolean {
  return transaction.recurring_on != null;
}

export const RECURRING_PILL = "Recurrente";

export function transactionTitle(transaction: Transaction): string {
  return transaction.name || transaction.categories.map((c) => c.name).join(" · ");
}

/** The one it counts under: the API lists it first. */
export function mainCategory(transaction: Transaction): string {
  return transaction.categories[0]?.name ?? "";
}

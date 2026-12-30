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
}

export function transactionTitle(transaction: Transaction): string {
  return transaction.name || transaction.categories.map((c) => c.name).join(" · ");
}

/** The one it counts under: the API lists it first. */
export function mainCategory(transaction: Transaction): string {
  return transaction.categories[0]?.name ?? "";
}

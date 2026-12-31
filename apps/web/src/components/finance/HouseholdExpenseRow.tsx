import { formatDayMonthYear } from "@/lib/dates";

import { MoneyDisplay } from "./MoneyDisplay";

export interface HouseholdExpense {
  id: string;
  category_id: string;
  category_name: string;
  amount_minor: number;
  currency: string;
  occurred_on: string;
  name: string | null;
  note: string | null;
  funding: "pot" | "member";
  paid_by_member_id: string | null;
  paid_by_name: string | null;
  expense_transaction_id: string | null;
  contribution_id: string | null;
}

export function expenseSource(expense: HouseholdExpense): string {
  return expense.funding === "pot" ? "Del pozo" : `Pagó ${expense.paid_by_name}`;
}

/** No visibility rules apply here (FR-M4-15) — never wrap this in PrivateBlock. */
export function HouseholdExpenseRow({
  expense,
  actions,
}: {
  expense: HouseholdExpense;
  /** What this member can do with it, below everything else. */
  actions?: React.ReactNode;
}) {
  return (
    <li className="hub-card flex flex-wrap items-start justify-between gap-2 p-4">
      <div className="flex min-w-32 flex-1 flex-col gap-1">
        <span className="font-bold">{expense.name || expense.category_name}</span>
        {expense.name ? (
          <span className="w-fit rounded-full border border-border bg-bg px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-text-muted">
            {expense.category_name}
          </span>
        ) : null}
        {expense.note ? (
          <span className="text-sm text-text-muted">{expense.note}</span>
        ) : null}
        <span className="text-xs tracking-wide text-text-muted">{formatDayMonthYear(expense.occurred_on)}</span>
      </div>
      <div className="ml-auto flex max-w-full flex-col items-end gap-2">
        <MoneyDisplay
          amountMinor={expense.amount_minor}
          currency={expense.currency}
          className="whitespace-nowrap text-lg font-bold"
        />
        <span className="rounded-full border border-border bg-bg px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-text-muted">
          {expenseSource(expense)}
        </span>
        {expense.contribution_id ? (
          <span className="rounded-full border border-brand bg-brand px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-brand-contrast">
            Cuenta como aporte
          </span>
        ) : null}
      </div>
      {actions ? (
        <div className="expense-actions flex basis-full flex-wrap items-center justify-end gap-2 lg:basis-auto lg:self-center">{actions}</div>
      ) : null}
    </li>
  );
}

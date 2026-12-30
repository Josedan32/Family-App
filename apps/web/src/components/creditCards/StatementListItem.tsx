import { MoneyDisplay } from "@/components/finance/MoneyDisplay";
import { IconLock } from "@/components/ui/Icons";
import { daysBetween, formatDateRange, formatDayMonthYear } from "@/lib/dates";
import { billedMinimum, type CreditCardStatement } from "@/lib/creditCards";

/** One row of the statement history. Latest is tagged; older limit dates go grey. */
export function StatementListItem({
  statement,
  currency,
  today,
  latest,
}: {
  statement: CreditCardStatement;
  currency: string;
  today: string;
  latest?: boolean;
}) {
  // What the bank confirmed goes before the estimate.
  const dueOn = statement.confirmed_due_on ?? statement.payment_due_on;
  const confirmed = statement.confirmed_total_minor !== null;
  const days = daysBetween(today, dueOn);
  const dueText =
    days >= 0
      ? `${formatDayMonthYear(dueOn)} · ${days === 0 ? "hoy" : `en ${days} ${days === 1 ? "día" : "días"}`}`
      : formatDayMonthYear(dueOn);
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-border bg-surface-sunken px-4 py-3.5">
      <div className="flex items-center gap-2">
        <span className="tabular flex-1 text-[0.9375rem] font-bold">
          {formatDateRange(statement.cycle_starts_on, statement.cycle_ends_on)}
        </span>
        {latest ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[0.6875rem] font-bold text-text-muted">
            <IconLock width={11} height={11} />
            Más reciente
          </span>
        ) : (
          <span className="text-text-muted">
            <IconLock width={13} height={13} />
          </span>
        )}
      </div>
      <MoneyDisplay
        amountMinor={statement.confirmed_total_minor ?? statement.closing_balance_minor}
        currency={currency}
        className="text-xl font-bold tracking-tight"
      />
      <dl className="tabular grid grid-cols-[1fr_auto] gap-y-1 text-[0.8125rem]">
        <dt className="text-text-muted">Pago mínimo</dt>
        <dd><MoneyDisplay amountMinor={billedMinimum(statement)} currency={currency} /></dd>
        <dt className="text-text-muted">Interés cobrado</dt>
        <dd><MoneyDisplay amountMinor={statement.interest_charged_minor} currency={currency} /></dd>
        {statement.fees_total_minor > 0 ? (
          <>
            <dt className="text-text-muted">Manejo y cargos</dt>
            <dd><MoneyDisplay amountMinor={statement.fees_total_minor} currency={currency} /></dd>
          </>
        ) : null}
        <dt className="text-text-muted">Fecha límite de pago</dt>
        <dd className={latest && days >= 0 ? "font-semibold text-warning" : "text-text-muted"}>{dueText}</dd>
      </dl>
      {confirmed ? (
        <span className="text-xs text-text-muted">Con las cifras de tu banco</span>
      ) : null}
    </div>
  );
}

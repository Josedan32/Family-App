import { formatMoney } from "@/lib/money";

import type { FinanceOverview } from "./useFinanceOverview";

export const STATUS_COPY: Record<
  FinanceOverview["summary"]["status"],
  { label: string; className: string }
> = {
  healthy: { label: "Saludable", className: "text-success" },
  tight: { label: "Ajustado", className: "text-warning" },
  overspent: { label: "En descubierto", className: "text-danger" },
};

function Kpi({
  label,
  amount,
  detail,
  status,
  problem = false,
  className = "",
}: {
  label: string;
  amount: string | undefined;
  detail?: string[];
  status?: { label: string; className: string };
  problem?: boolean;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      aria-busy={amount === undefined || undefined}
      className={`hub-card min-h-[5.75rem] min-w-0 px-4 py-3 ${className}`}
    >
      <div className="flex items-baseline justify-between gap-2 text-[0.8125rem]">
        <p className="font-medium text-text-muted">{label}</p>
        {status ? (
          <p className={`whitespace-nowrap font-semibold ${status.className}`}>{status.label}</p>
        ) : null}
      </div>
      {amount === undefined ? (
        <div aria-hidden="true" className="mt-1.5 h-7 w-32 animate-pulse rounded-lg bg-surface-sunken" />
      ) : (
        <p
          data-testid="kpi-amount"
          className={`tabular text-xl font-semibold @min-[24rem]:text-[1.375rem] leading-8 tracking-tight ${
            problem ? "text-danger" : "text-text"
          }`}
        >
          {amount}
        </p>
      )}
      {detail ? (
        <p className="tabular text-xs text-text-muted">
          {detail.map((part, i) => (
            <span key={part}>
              {i > 0 ? " · " : null}
              <span className="whitespace-nowrap">{part}</span>
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

export function KpiRow({ overview }: { overview: FinanceOverview | undefined }) {
  const summary = overview?.summary;
  const money = (amount: number | undefined) =>
    summary && amount !== undefined ? formatMoney(amount, summary.currency) : undefined;

  return (
    // The column's own width decides: beside the entry form, a tablet leaves
    // less room for three amounts than a phone in landscape does.
    <div className="@container">
      <div className="grid grid-cols-2 gap-3 @min-[35rem]:grid-cols-3">
        <Kpi label="Ingresos" amount={money(summary?.income_minor)} />
        <Kpi label="Gastos" amount={money(summary?.expenses_minor)} />
        <Kpi
          label="Te queda"
          className="col-span-2 @min-[35rem]:col-span-1"
          amount={money(summary?.remaining_minor)}
          status={summary && STATUS_COPY[summary.status]}
          problem={summary !== undefined && summary.remaining_minor < 0}
          detail={
            summary
              ? [
                  `Ahorro ${money(summary.saved_minor)}`,
                  `Deudas ${money(summary.debt_payments_minor)}`,
                ]
              : undefined
          }
        />
      </div>
    </div>
  );
}

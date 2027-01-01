import { IconCalendarBlank } from "@/components/ui/Icons";
import { formatDayMonth } from "@/lib/dates";
import { formatMoney, formatSigned } from "@/lib/money";

import type { MonthPlan } from "./usePlan";

const left = (plan: MonthPlan) => formatMoney(Math.abs(plan.left_minor), plan.currency);

export function PlanSummary({ plan }: { plan: MonthPlan }) {
  const short = plan.left_minor < 0;
  return (
    <section aria-label="Cómo va el mes" className="hub-card flex flex-col gap-3 p-4">
      <div>
        <p className="text-sm text-text-muted">
          {short ? "Te falta para cumplir el plan" : "Te queda si cumples el plan"}
        </p>
        <p
          className={`tabular text-[min(2.5rem,11.5vw)] font-bold leading-tight tracking-tight ${short ? "text-danger" : ""}`}
        >
          {left(plan)}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap justify-between gap-x-3 text-sm">
          <span>
            {plan.done_count} de {plan.total_count} hechos
          </span>
          <span className="text-text-muted">
            Por pagar y ahorrar{" "}
            <b className="tabular whitespace-nowrap text-text">
              {formatMoney(plan.pending_minor, plan.currency)}
            </b>
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Hechos del mes"
          aria-valuemin={0}
          aria-valuenow={plan.done_count}
          aria-valuemax={Math.max(plan.total_count, 1)}
          className="h-2 overflow-hidden rounded-full bg-surface-sunken"
        >
          <span
            className="block h-full rounded-full bg-brand"
            style={{ width: `${(plan.done_count / Math.max(plan.total_count, 1)) * 100}%` }}
          />
        </div>
      </div>
      {plan.next ? (
        <p className="flex items-center gap-2 text-sm">
          <IconCalendarBlank className="flex-none text-text-muted" />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {plan.next.due_on < plan.today ? "Pendiente: " : "Sigue: "}
            <b>{plan.next.name}</b>
            {plan.next.due_on < plan.today ? ", venció el " : ", el "}
            {formatDayMonth(plan.next.due_on)}
          </span>
        </p>
      ) : plan.total_count > 0 && plan.pending_minor === 0 ? (
        <p className="text-sm text-success">No te falta nada este mes.</p>
      ) : null}
    </section>
  );
}

/** How what is left comes out: what comes in, minus every section. */
export function PlanBreakdown({ plan }: { plan: MonthPlan }) {
  const rows: [string, string, number, "income" | "expense"][] = plan.sections.map((s) => [
    s.id, s.name, s.total_minor, s.kind === "income" ? "income" : "expense",
  ]);
  if (plan.unplanned_income_minor > 0) {
    rows.push(["other-income", "Otros ingresos", plan.unplanned_income_minor, "income"]);
  }
  if (plan.unplanned_expenses_minor > 0) {
    rows.push(["unplanned", "Sin presupuesto", plan.unplanned_expenses_minor, "expense"]);
  }
  const short = plan.left_minor < 0;
  return (
    <section aria-label="De dónde sale lo que te queda" className="hub-card p-4">
      <h2 className="mb-2 text-base font-semibold">Te queda</h2>
      <dl className="text-sm">
        {rows.map(([id, name, amount, kind]) => (
          <div key={id} className="flex justify-between gap-3 py-1.5">
            <dt className="min-w-0 text-text-muted [overflow-wrap:anywhere]">{name}</dt>
            <dd className="tabular whitespace-nowrap">
              {amount === 0
                ? formatMoney(0, plan.currency)
                : formatSigned(amount, plan.currency, kind)}
            </dd>
          </div>
        ))}
        <div className="mt-1.5 flex justify-between gap-3 border-t border-border pt-3 text-base font-bold">
          <dt>{short ? "Te falta" : "Te queda"}</dt>
          <dd className={`tabular whitespace-nowrap ${short ? "text-danger" : ""}`}>{left(plan)}</dd>
        </div>
      </dl>
    </section>
  );
}

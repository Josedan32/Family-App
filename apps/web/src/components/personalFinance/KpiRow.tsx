"use client";

import Link from "next/link";
import { useId, useState } from "react";

import { useModuleOff } from "@/components/layout/ModulesProvider";
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCheckCircle,
  IconChevronRight,
  type IconComponent,
} from "@/components/ui/Icons";
import { Sheet } from "@/components/ui/Sheet";
import { formatMoney, formatSigned } from "@/lib/money";

import type { FinanceOverview } from "./useFinanceOverview";

type Summary = FinanceOverview["summary"];

export const STATUS_COPY: Record<
  Summary["status"],
  { label: string; className: string; Icon: IconComponent }
> = {
  healthy: { label: "Saludable", className: "text-success", Icon: IconCheckCircle },
  tight: { label: "Ajustado", className: "text-warning", Icon: IconAlertTriangle },
  overspent: { label: "En descubierto", className: "text-danger", Icon: IconAlertCircle },
};

/** What left the account. Its color ties each row to its part of the bar. */
const SPENT = [
  { part: "expenses", label: "Gastos", key: "expenses_minor", color: "bg-[var(--chart-neutral)]" },
  { part: "saved", label: "Ahorro", key: "saved_minor", color: "bg-savings" },
  { part: "debts", label: "Deudas y tarjetas", key: "debt_payments_minor", color: "bg-debt" },
] as const;

/** Beyond this many characters 40px no longer fit a 360px phone. The `cqi` cap
    below is for enlarged text, which would break the figure in two. */
const LONGEST_AT_FULL_SIZE = 12;

/** Each amount is its own share: the browser divides the width, not the money. */
function SplitBar({ summary }: { summary: Summary }) {
  const parts = [
    ...SPENT.map(({ part, key, color }) => ({ part, color, amount: summary[key] })),
    { part: "left", color: "bg-brand", amount: summary.remaining_minor },
  ].filter(({ amount }) => amount > 0);
  return (
    <div
      aria-hidden="true"
      className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-surface-sunken"
    >
      {parts.map(({ part, color, amount }) => (
        <span key={part} data-part={part} className={color} style={{ flexGrow: amount }} />
      ))}
    </div>
  );
}

function Row({ label, amount, color }: { label: string; amount: string; color?: string }) {
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <dt className="flex min-w-0 items-center gap-2 text-text-muted">
        <span aria-hidden="true" className={`h-2 w-2 flex-none rounded-full ${color ?? ""}`} />
        {label}
      </dt>
      <dd data-testid="kpi-amount" className="tabular whitespace-nowrap font-semibold">
        {amount}
      </dd>
    </div>
  );
}

function Figures({ summary }: { summary: Summary }) {
  const { currency, remaining_minor: left } = summary;
  const status = STATUS_COPY[summary.status];
  const headline = formatMoney(left, currency).replace("-", "−");
  return (
    <>
      <div className="flex min-w-0 flex-col gap-2">
        <p
          data-testid="kpi-amount"
          className={`tabular font-bold leading-10 tracking-tight [overflow-wrap:anywhere] ${
            headline.length > LONGEST_AT_FULL_SIZE
              ? "text-[min(1.75rem,14cqi)]"
              : "text-[min(2.5rem,17cqi)]"
          } ${left < 0 ? "text-danger" : "text-text"}`}
        >
          {headline}
        </p>
        <p className={`flex items-center gap-1 text-sm font-semibold ${status.className}`}>
          <status.Icon className="flex-none text-base" />
          {status.label}
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-4 @min-[35rem]:row-span-2">
        <SplitBar summary={summary} />
        <dl className="flex flex-col gap-2">
          <Row label="Entró" amount={formatMoney(summary.income_minor, currency)} />
          {SPENT.map(({ part, label, key, color }) => (
            <Row
              key={part}
              label={label}
              color={color}
              amount={
                summary[key] === 0
                  ? formatMoney(0, currency)
                  : formatSigned(summary[key], currency, "expense")
              }
            />
          ))}
        </dl>
      </div>
    </>
  );
}

/** Only when one is over its limit: nothing else on this page says so. */
function ExceededBudgets({ overview }: { overview: FinanceOverview }) {
  const off = useModuleOff();
  const count = overview.budgets.filter((line) => line.exceeded).length;
  if (count === 0 || off("budgets")) return null;
  return (
    <Link
      href={`/personal/presupuestos?vista=categorias&mes=${overview.period}`}
      className="hub-press mt-2 flex min-h-[44px] items-center gap-2 text-sm font-semibold text-danger"
    >
      <IconAlertCircle className="flex-none text-base" />
      <span className="flex-1">
        {count === 1 ? "1 presupuesto superado" : `${count} presupuestos superados`}
      </span>
      <IconChevronRight className="flex-none" />
    </Link>
  );
}

/** Says what services/finance_summary.py and services/budgets.py do. */
function HowItIsCalculated() {
  return (
    <div className="flex flex-col gap-4 pb-4 text-base">
      <p className="font-semibold">
        Lo que entró, menos gastos, ahorro y pagos de deudas, es lo que te queda.
      </p>
      <ul className="flex flex-col gap-2">
        <li>
          <strong className="font-semibold">Gastos:</strong> Lo que registraste este mes y tus
          aportes al hogar.
        </li>
        <li>
          <strong className="font-semibold">Ahorro:</strong> Lo que pasaste a tus metas.
        </li>
        <li>
          <strong className="font-semibold">Deudas y tarjetas:</strong> Los abonos a deudas y los
          pagos de tu tarjeta.
        </li>
      </ul>
      <div className="flex flex-col gap-2">
        <h3 className="font-semibold">¿Y lo que compro con tarjeta?</h3>
        <p>
          No resta al comprar, sino cuando pagas la tarjeta. En los presupuestos sí cuenta desde el
          día de la compra. Por eso esas cifras pueden no coincidir.
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        <li>
          <strong className="font-semibold">Saludable:</strong> te queda al menos el 10&nbsp;% de lo
          que entró.
        </li>
        <li>
          <strong className="font-semibold">Ajustado:</strong> te queda menos del 10&nbsp;%.
        </li>
        <li>
          <strong className="font-semibold">En descubierto:</strong> salió más de lo que entró.
        </li>
      </ul>
    </div>
  );
}

/** The month in one card: what is left first, then where the rest went. */
export function KpiRow({
  overview,
  actions,
}: {
  overview: FinanceOverview | undefined;
  /** What can be done about it, under the figures. */
  actions?: React.ReactNode;
}) {
  const titleId = useId();
  const [explaining, setExplaining] = useState(false);
  const summary = overview?.summary;

  return (
    <>
      {/* The column's own width decides: beside the entry form, a tablet leaves
          less room than a phone in landscape does. */}
      <section
        data-tour="finances.left"
        aria-labelledby={titleId}
        aria-busy={summary === undefined || undefined}
        className="hub-card @container min-w-0 p-4"
      >
        <h2 id={titleId} className="text-sm font-medium text-text-muted">
          Te queda este mes
        </h2>
        {summary ? (
          <div className="mt-2 grid gap-x-8 gap-y-4 @min-[35rem]:grid-cols-2">
            <Figures summary={summary} />
            <button
              type="button"
              onClick={() => setExplaining(true)}
              className="hub-press -my-2 min-h-[44px] justify-self-start text-sm font-semibold text-brand"
            >
              Cómo se calcula
            </button>
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="mt-2 h-[17rem] animate-pulse rounded-xl bg-surface-sunken @min-[35rem]:h-40"
          />
        )}
        {overview ? <ExceededBudgets overview={overview} /> : null}
        {actions ? <div className="mt-4">{actions}</div> : null}
      </section>
      {/* Outside the container: it would hold a fixed child inside itself. */}
      <Sheet
        animated
        open={explaining}
        onClose={() => setExplaining(false)}
        title="Cómo se calcula"
      >
        <HowItIsCalculated />
      </Sheet>
    </>
  );
}

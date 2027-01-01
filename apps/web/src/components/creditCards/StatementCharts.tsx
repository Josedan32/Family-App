"use client";

import { useState } from "react";

import { CategoryList } from "@/components/personalFinance/CategoryBars";
import { barHeights } from "@/lib/chartGeometry";
import {
  moneyGap,
  statementTotal,
  type CreditCardStatement,
  type CreditCardStatementBreakdown,
  type CreditCardStatementDetail,
} from "@/lib/creditCards";
import { formatDayLongMonth, formatDayMonthYear } from "@/lib/dates";
import { formatMoney } from "@/lib/money";

import { CardSection, FigureRow } from "./CardSection";

const SHOWN = 6;

function changeText(
  statement: CreditCardStatement,
  previous: CreditCardStatement | undefined,
  currency: string,
): string {
  if (!previous) return "Es el primer corte que se muestra";
  const gap = moneyGap(statementTotal(statement), statementTotal(previous));
  if (gap === 0) return "Igual que el corte anterior";
  return `${formatMoney(Math.abs(gap), currency)} ${gap > 0 ? "más" : "menos"} que el anterior`;
}

/** The total of the last cut-offs, oldest first. One alone has no trend. */
export function StatementTrend({
  newestFirst,
  currency,
}: {
  newestFirst: CreditCardStatementDetail[];
  currency: string;
}) {
  const shown = newestFirst.slice(0, SHOWN).reverse();
  const [choice, setChoice] = useState<string | null>(null);
  if (shown.length < 2) return null;

  const chosen = shown.findIndex(({ id }) => id === choice);
  const index = chosen < 0 ? shown.length - 1 : chosen;
  const current = shown[index];
  const heights = barHeights(shown.map(statementTotal), 100);

  return (
    <CardSection title="Cómo va cambiando">
      <div data-testid="statement-figure" aria-live="polite" className="flex flex-col">
        <span className="text-sm text-text-muted">
          Corte del {formatDayLongMonth(current.cycle_ends_on)}
        </span>
        <span className="tabular text-[1.75rem] font-semibold leading-tight tracking-tight">
          {formatMoney(statementTotal(current), currency)}
        </span>
        <span className="text-sm text-text-muted">
          {changeText(current, shown[index - 1], currency)}
        </span>
      </div>
      <div role="group" aria-label="Total de cada corte" className="flex">
        {shown.map((statement, i) => {
          const active = i === index;
          return (
            <button
              key={statement.id}
              type="button"
              aria-pressed={active}
              aria-label={`Corte del ${formatDayLongMonth(statement.cycle_ends_on)}`}
              onClick={() => setChoice(statement.id)}
              className="hub-row flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-2"
            >
              <span className="flex h-30 w-full items-end justify-center @sm:h-60">
                <span
                  data-bar=""
                  className={`w-full max-w-12 rounded-t bg-brand ${active ? "" : "opacity-45"}`}
                  style={{ height: `${heights[i]}%` }}
                />
              </span>
              <span className={`text-xs ${active ? "font-semibold text-text" : "text-text-muted"}`}>
                {formatDayMonthYear(statement.cycle_ends_on).split(" ")[1]}
              </span>
            </button>
          );
        })}
      </div>
      <dl className="border-t border-border pt-3 text-sm">
        <FigureRow
          label="Interés cobrado en ese corte"
          value={formatMoney(
            current.breakdown?.interest_minor ?? current.interest_charged_minor,
            currency,
          )}
        />
      </dl>
      {/* A table ignores the 1px width of sr-only and would widen the page. */}
      <div className="sr-only">
        <table>
          <caption>Total de cada corte</caption>
          <thead>
            <tr>
              <th scope="col">Corte</th>
              <th scope="col">Total</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((statement) => (
              <tr key={statement.id}>
                <th scope="row">{formatDayMonthYear(statement.cycle_ends_on)}</th>
                <td>{formatMoney(statementTotal(statement), currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </CardSection>
  );
}

function bankText(breakdown: CreditCardStatementBreakdown, currency: string): string {
  return [
    breakdown.interest_minor > 0
      ? `Interés ${formatMoney(breakdown.interest_minor, currency)}`
      : null,
    breakdown.fees_minor > 0
      ? `manejo y cargos ${formatMoney(breakdown.fees_minor, currency)}`
      : null,
  ]
    .filter(Boolean)
    .join(", ")
    .replace(/^m/, "M");
}

/** What the cycle added: what was bought, what the bank charged and where it went. */
export function StatementDetail({
  breakdown,
  currency,
}: {
  breakdown: CreditCardStatementBreakdown | null;
  currency: string;
}) {
  if (!breakdown) {
    return (
      <p className="text-sm text-text-muted">No hay detalle de las compras de este corte.</p>
    );
  }
  const parts = [
    { label: "Lo que compraste", amount: breakdown.spent_minor, color: "bg-brand" },
    { label: "Lo que cobró el banco", amount: breakdown.bank_minor, color: "bg-debt" },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2.5">
        <div aria-hidden="true" className="flex h-3 gap-0.5 overflow-hidden rounded-full">
          {parts
            .filter(({ amount }) => amount > 0)
            .map(({ label, amount, color }) => (
              <span key={label} className={`min-w-1 ${color}`} style={{ flexGrow: amount }} />
            ))}
        </div>
        <dl className="flex flex-col gap-1.5">
          {parts.map(({ label, amount, color }) => (
            <FigureRow
              key={label}
              label={label}
              value={formatMoney(amount, currency)}
              swatch={color}
            />
          ))}
        </dl>
        <p className="text-xs text-text-muted">
          {breakdown.bank_minor > 0 ? `${bankText(breakdown, currency)}. ` : ""}
          Sin contar tus pagos ni el saldo anterior.
        </p>
      </div>
      {breakdown.categories.length ? (
        <div className="flex flex-col gap-3 border-t border-border pt-3">
          <h3 className="text-base font-semibold">En qué se fue</h3>
          <CategoryList
            label="Compras por categoría"
            categories={breakdown.categories}
            currency={currency}
          />
        </div>
      ) : null}
    </div>
  );
}

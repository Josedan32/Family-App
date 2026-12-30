"use client";

import { useState } from "react";

import { Segmented } from "@/components/ui/Segmented";
import { barHeights, linePoints } from "@/lib/chartGeometry";
import { formatMoney } from "@/lib/money";
import { monthLabel } from "@/lib/months";

import { Panel } from "./Panel";
import type { FinanceOverview } from "./useFinanceOverview";

export type TrendView = "expenses" | "compare" | "savings";
type Month = FinanceOverview["months"][number];

const VIEWS = [
  { value: "expenses", label: "Gastos" },
  { value: "compare", label: "Comparar" },
  { value: "savings", label: "Ahorro" },
] as const;

const PLOT_HEIGHT = 96;
const EXPENSES = { key: "expenses_minor", label: "Gastos", color: "bg-expense" } as const;
const INCOME = { key: "income_minor", label: "Ingresos", color: "bg-income" } as const;
const SAVINGS = { key: "savings_balance_minor", label: "Ahorro acumulado", color: "bg-savings" } as const;
const SERIES = { expenses: [EXPENSES], compare: [INCOME, EXPENSES], savings: [SAVINGS] } as const;

function SavingsLine({ months, selected }: { months: Month[]; selected: string }) {
  const points = linePoints(months.map((m) => m.savings_balance_minor), 100, PLOT_HEIGHT);
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-2"
      style={{ height: PLOT_HEIGHT }}
    >
      <svg
        viewBox={`0 0 100 ${PLOT_HEIGHT}`}
        preserveAspectRatio="none"
        className="h-full w-full overflow-visible"
      >
        <polyline
          points={points.map(({ x, y }) => `${x},${y}`).join(" ")}
          fill="none"
          stroke="var(--savings)"
          strokeWidth="2"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {points.map(({ x, y }, i) => (
        <span
          key={months[i].period}
          className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-savings ${
            months[i].period === selected ? "h-4 w-4" : "h-2.5 w-2.5"
          }`}
          style={{ left: `${x}%`, top: y }}
        />
      ))}
    </div>
  );
}

export function TrendViews({
  view,
  onChange,
}: {
  view: TrendView;
  onChange: (view: TrendView) => void;
}) {
  return <Segmented label="Qué mostrar" options={VIEWS} value={view} onChange={onChange} />;
}

export function TrendChart({ overview, view }: { overview: FinanceOverview; view: TrendView }) {
  const { months, period, currency } = overview;
  // Tied to the period it was made in, so opening another month starts afresh.
  const [choice, setChoice] = useState({ period, month: period });
  const selected = choice.period === period ? choice.month : period;
  const current = months.find((m) => m.period === selected) ?? months[months.length - 1];
  const series = SERIES[view];
  // One shared scale: bars side by side must be comparable.
  const heights = barHeights(months.flatMap((m) => series.map((s) => m[s.key])), PLOT_HEIGHT);

  return (
    <>
      <div data-testid="trend-figure" aria-live="polite" className="min-h-[2.75rem] text-sm">
        <p className="text-text-muted">{monthLabel(current.period)}</p>
        <p className="flex flex-wrap gap-x-4">
          {series.map((s) => (
            <span key={s.key} className="flex items-center gap-2">
              <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${s.color}`} />
              {s.label}
              <span className="tabular font-semibold">{formatMoney(current[s.key], currency)}</span>
            </span>
          ))}
        </p>
      </div>
      <div key={view} className="hub-enter-fast relative flex">
        {view === "savings" ? <SavingsLine months={months} selected={selected} /> : null}
        {months.map((month, i) => {
          const active = month.period === selected;
          return (
            <button
              key={month.period}
              type="button"
              aria-pressed={active}
              aria-label={monthLabel(month.period)}
              onClick={() => setChoice({ period, month: month.period })}
              className="hub-row flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl py-2"
            >
              <span className="flex w-full items-end justify-center gap-1" style={{ height: PLOT_HEIGHT }}>
                {view === "savings"
                  ? null
                  : series.map((s, j) => (
                      <span
                        key={s.key}
                        className={`w-full rounded-t ${s.color} ${
                          series.length > 1 ? "max-w-3" : "max-w-6"
                        } ${active ? "" : "opacity-45"}`}
                        style={{ height: heights[i * series.length + j] }}
                      />
                    ))}
              </span>
              <span className={`text-xs ${active ? "font-semibold text-text" : "text-text-muted"}`}>
                {monthLabel(month.period).slice(0, 3)}
              </span>
            </button>
          );
        })}
      </div>
      {/* A table ignores the 1px width of sr-only and would widen the page. */}
      <div className="sr-only">
        <table>
          <caption>Últimos 6 meses</caption>
          <thead>
            <tr>
              <th scope="col">Mes</th>
              <th scope="col">Ingresos</th>
              <th scope="col">Gastos</th>
              <th scope="col">Ahorro acumulado</th>
            </tr>
          </thead>
          <tbody>
            {months.map((month) => (
              <tr key={month.period}>
                <th scope="row">{monthLabel(month.period)}</th>
                <td>{formatMoney(month.income_minor, currency)}</td>
                <td>{formatMoney(month.expenses_minor, currency)}</td>
                <td>{formatMoney(month.savings_balance_minor, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function MonthlyTrend({
  overview,
  error,
  onRetry,
}: {
  overview: FinanceOverview | undefined;
  error?: boolean;
  onRetry?: () => void;
}) {
  const [view, setView] = useState<TrendView>("expenses");
  return (
    <Panel
      title="Últimos 6 meses"
      loading={!overview}
      error={error && !overview}
      onRetry={onRetry}
      minHeight="17rem"
      action={<TrendViews view={view} onChange={setView} />}
    >
      {overview ? <TrendChart overview={overview} view={view} /> : null}
    </Panel>
  );
}

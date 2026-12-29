import { donutArcs } from "@/lib/chartGeometry";
import { formatMoney } from "@/lib/money";

import { Panel } from "./Panel";
import type { FinanceOverview } from "./useFinanceOverview";

/** How much accent each slice keeps, largest first. The legend carries the meaning. */
const ACCENT_STEPS = [100, 80, 62, 46, 32, 18, 0];
const GAP = 60;

function sliceColor(index: number): string {
  return `color-mix(in oklab, var(--brand) ${ACCENT_STEPS[index] ?? 0}%, var(--chart-neutral))`;
}

const percent = new Intl.NumberFormat("es-CO", { style: "percent", maximumFractionDigits: 1 });

export function CategoryDonut({
  overview,
  error,
  onRetry,
}: {
  overview: FinanceOverview | undefined;
  error?: boolean;
  onRetry?: () => void;
}) {
  const slices = overview?.categories ?? [];
  const arcs = donutArcs(slices.map((slice) => slice.share_bp));

  return (
    <Panel
      title="Gastos por categoría"
      loading={!overview}
      error={error && !overview}
      onRetry={onRetry}
      minHeight="17rem"
    >
      {!overview || slices.length === 0 ? (
        <p className="flex flex-1 items-center justify-center text-sm text-text-muted">
          Sin gastos este mes
        </p>
      ) : (
        <div className="flex flex-1 flex-wrap items-center justify-center gap-x-4 gap-y-3">
          <div className="relative h-36 w-36 xl:h-32 xl:w-32 flex-none">
            <svg viewBox="0 0 144 144" aria-hidden="true" className="h-full w-full -rotate-90">
              {arcs.map(({ offset, length }, i) => (
                <circle
                  key={slices[i].category_id ?? "others"}
                  cx="72"
                  cy="72"
                  r="62"
                  fill="none"
                  strokeWidth="16"
                  pathLength={10_000}
                  style={{ stroke: sliceColor(i) }}
                  strokeDasharray={`${arcs.length > 1 ? Math.max(length - GAP, length / 2) : length} 10000`}
                  strokeDashoffset={-offset}
                />
              ))}
            </svg>
            <p
              data-testid="donut-total"
              className="absolute inset-0 flex flex-col items-center justify-center text-center"
            >
              <span className="text-xs text-text-muted">Gastos</span>
              <span className="tabular text-sm font-semibold">
                {formatMoney(overview.summary.expenses_minor, overview.currency)}
              </span>
            </p>
          </div>
          {/* The legend doubles as the chart's text equivalent. */}
          <table className="min-w-0 flex-1 basis-[13.5rem] text-[0.8125rem]">
            <caption className="sr-only">Gastos por categoría</caption>
            <thead className="sr-only">
              <tr>
                <th scope="col">Categoría</th>
                <th scope="col">Valor</th>
                <th scope="col">Porcentaje</th>
              </tr>
            </thead>
            <tbody>
              {slices.map((slice, i) => (
                <tr key={slice.category_id ?? "others"}>
                  <th scope="row" className="w-full max-w-0 py-[3px] text-left font-normal">
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 flex-none rounded-full"
                        style={{ background: sliceColor(i) }}
                      />
                      <span className="truncate">{slice.name}</span>
                    </span>
                  </th>
                  <td className="tabular whitespace-nowrap pl-2 text-right">
                    {formatMoney(slice.amount_minor, overview.currency)}
                  </td>
                  <td className="tabular whitespace-nowrap pl-2 text-right text-text-muted">
                    {percent.format(slice.share_bp / 10_000)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

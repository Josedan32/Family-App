import { Card } from "@/components/ui/Card";
import { IconChevronRight } from "@/components/ui/Icons";
import { formatDayMonth } from "@/lib/dates";

export interface BalanceRow {
  member_id: string;
  display_name: string;
  effort_points: number;
  completed_count: number;
  pending_count: number;
  absent_until: string | null;
}

export function EffortBalanceBar({
  rows,
  windowDays,
}: {
  rows: BalanceRow[];
  /** How far back the points are counted, from the API. */
  windowDays?: number;
}) {
  // Scale against the highest balance, not against 100: the number that
  // matters is the gap between people, not an absolute score.
  const highest = Math.max(1, ...rows.map((row) => row.effort_points));
  const total = rows.reduce((sum, row) => sum + row.effort_points, 0);

  return (
    <Card>
      {/* Folded: it matters after the chores of the day, not before them. */}
      <details className="group">
        <summary className="-m-4 flex cursor-pointer list-none items-center gap-2 p-4 [&::-webkit-details-marker]:hidden">
          <IconChevronRight className="flex-none text-text-muted transition-transform group-open:rotate-90" />
          <span className="min-w-0 flex-1 text-sm font-bold">
            {windowDays ? `Esfuerzo de los últimos ${windowDays} días` : "Esfuerzo"}
          </span>
          <span className="text-xs text-text-muted">{total} pts en total</span>
        </summary>
        <div className="flex flex-col gap-4 pt-6">
          {rows.map((row) => {
            const absent = row.absent_until !== null;
            return (
              <div key={row.member_id} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold">{row.display_name}</span>
                  <span className="whitespace-nowrap text-base font-bold tabular-nums">
                    {row.effort_points} pts
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={row.effort_points}
                  aria-valuemin={0}
                  aria-valuemax={highest}
                  aria-label={`Esfuerzo de ${row.display_name}`}
                  className="h-2.5 overflow-hidden rounded-full bg-surface-sunken"
                >
                  <div
                    className={`h-full rounded-full ${absent ? "bg-text-muted/40" : "bg-brand"}`}
                    style={{ width: `${(row.effort_points / highest) * 100}%` }}
                  />
                </div>
                {absent ? (
                  <span className="text-xs text-text-muted">
                    Ausente hasta el {formatDayMonth(row.absent_until as string)}
                  </span>
                ) : (
                  <span className="text-xs tabular-nums text-text-muted">
                    {row.completed_count} hechas · {row.pending_count} pendientes
                  </span>
                )}
              </div>
            );
          })}
          <span className="text-xs text-text-muted">
            Las barras se comparan con quien más puntos lleva, no con un máximo fijo.
          </span>
        </div>
      </details>
    </Card>
  );
}

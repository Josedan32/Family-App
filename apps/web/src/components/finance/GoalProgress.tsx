import type { CSSProperties } from "react";

const TONE = { savings: "var(--savings)", debt: "var(--debt)", success: "var(--success)" };
const MILESTONES = [25, 50, 75];

/** How far along something is: a thumb that travels to it and says the figure. */
export function GoalProgress({
  percent,
  label,
  tone = "savings",
  finish,
}: {
  /** Whole percent as the API reports it, above 100 included. */
  percent: number;
  label: string;
  tone?: keyof typeof TONE;
  /** What waits at the end; it lights up on arrival. */
  finish?: React.ReactNode;
}) {
  const done = percent >= 100;
  const reach = `${Math.min(Math.max(percent, 0), 100)}%`;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.max(percent, 0)}
      aria-valuemin={0}
      aria-valuemax={100}
      data-done={done || undefined}
      style={{ "--tone": done ? TONE.success : TONE[tone] } as CSSProperties}
      className="flex items-end gap-2"
    >
      <div className="relative min-w-0 flex-1 px-2 pt-8">
        <div className="relative h-2.5 rounded-full bg-surface-sunken ring-1 ring-inset ring-border">
          <div data-fill className="goal-fill absolute inset-y-0 left-0 rounded-full" style={{ width: reach }}>
            <span className="absolute -right-2 top-1/2 h-4 w-4 -translate-y-1/2">
              <span className="goal-thumb block h-full w-full rounded-full bg-surface" />
              <span className="tabular absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-full border border-border bg-surface px-2 text-xs font-semibold text-text shadow-sm">
                {percent}%
              </span>
            </span>
          </div>
          {MILESTONES.map((at) => (
            <span
              key={at}
              data-milestone
              aria-hidden="true"
              // Under the fill it turns to the card's colour, to stay seen.
              className={`absolute top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full ${
                percent >= at ? "bg-surface/80" : "bg-text-muted/50"
              }`}
              style={{ left: `${at}%` }}
            />
          ))}
        </div>
      </div>
      {finish ? (
        <span
          aria-hidden="true"
          className={`goal-finish -mb-2 flex h-6 flex-none items-center text-[1.375rem] ${
            done ? "text-success" : "text-text-muted opacity-40"
          }`}
        >
          {finish}
        </span>
      ) : null}
    </div>
  );
}

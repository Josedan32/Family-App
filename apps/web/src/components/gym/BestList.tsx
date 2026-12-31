import { bestLabel, bestText, type Best } from "@/lib/gym/progress";
import type { WeightUnit } from "@/lib/gym/weight";

/** Each record with its name. */
export function BestList({ bests, unit }: { bests: Best[]; unit: WeightUnit }) {
  return (
    <dl className="flex flex-col gap-1">
      {bests.map((best) => (
        <div
          key={`${best.kind}-${best.weight_g}`}
          className="flex items-baseline justify-between gap-3 text-sm"
        >
          <dt className="min-w-0 text-text-muted">{bestLabel(best)}</dt>
          <dd className="tabular flex-none font-bold text-brand">{bestText(best, unit)}</dd>
        </div>
      ))}
    </dl>
  );
}

import { IconCheck } from "@/components/ui/Icons";

import { MoneyDisplay } from "./MoneyDisplay";
import { pledgeStatus } from "./pledgeStatus";

export interface PledgeFigures {
  pledged_minor: number;
  contributed_minor: number;
  missing_minor: number;
}

/** Where a member stands against their quota for the period. */
export function PledgeStatusLine({
  figures,
  currency,
}: {
  figures: PledgeFigures;
  currency: string;
}) {
  const status = pledgeStatus(figures.pledged_minor, figures.contributed_minor);
  if (status === "complete") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-income">
        <IconCheck />
        Completó su cuota
      </span>
    );
  }
  if (status === "pending") {
    return (
      <span className="flex items-center gap-1 text-xs font-semibold text-warning">
        Le faltan{" "}
        <MoneyDisplay amountMinor={figures.missing_minor} currency={currency} className="text-xs" />
      </span>
    );
  }
  return <span className="text-xs text-text-muted">Sin cuota asignada</span>;
}

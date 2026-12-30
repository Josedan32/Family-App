import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

import type { PaymentMethod } from "./TransactionForm";

const NO_OPEN_PERIOD = "no_open_period";

/**
 * An expense the member paid as their contribution to the household (FR-M4-12).
 * The API records the matching personal movement itself: never send both.
 */
export function saveMemberContribution(expense: {
  category_id: string;
  amount_minor: number;
  occurred_on: string;
  name?: string | null;
  note: string | null;
  payment_method: PaymentMethod;
}) {
  return clientFetch(
    "/household-expenses",
    {
      method: "POST",
      body: JSON.stringify({ ...expense, funding: "member", counts_as_contribution: true }),
    },
    { quietOn: [NO_OPEN_PERIOD] },
  );
}

/** Why the API rejected a movement, in words that say what to do next. */
export function rejectionMessage(error: ApiError): string {
  return error.type === NO_OPEN_PERIOD
    ? "No hay un periodo de aportes abierto. Ábrelo en Aportes o desmarca la casilla."
    : error.message;
}

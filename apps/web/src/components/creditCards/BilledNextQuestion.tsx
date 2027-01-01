import { inConfirmedStatement, type CreditCard } from "@/lib/creditCards";
import { formatDayLongMonth } from "@/lib/dates";

import { Chips } from "./Chips";

const ANSWERS = [
  { value: "billed", label: "Sí, ya está" },
  { value: "next", label: "No, sale en el próximo" },
] as const;

/** The bank can leave what was bought near the cut-off for the next statement,
 *  and the date alone does not tell. */
export function BilledNextQuestion({
  card,
  day,
  value,
  onChange,
}: {
  card: CreditCard;
  day: string;
  value: boolean;
  onChange: (billedNext: boolean) => void;
}) {
  if (!card.latest_statement || !inConfirmedStatement(card, day)) return null;
  return (
    <Chips
      label={`¿Ya salió en tu extracto del ${formatDayLongMonth(card.latest_statement.cycle_ends_on)}?`}
      options={ANSWERS}
      value={value ? "next" : "billed"}
      onChange={(answer) => onChange(answer === "next")}
    />
  );
}

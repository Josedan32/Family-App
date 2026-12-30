import type { CreditCard } from "@/lib/creditCards";
import { addDays, formatDayLongMonth } from "@/lib/dates";
import { formatMoney } from "@/lib/money";

import { CardSection } from "./CardSection";

export function NextStatementPanel({ card }: { card: CreditCard }) {
  return (
    <CardSection
      title="Próximo extracto"
      value={formatMoney(card.next_statement_minor, card.currency)}
    >
      <p className="-mt-1 text-sm text-text-muted">
        Va sumando hasta el corte del {formatDayLongMonth(card.next_cutoff_on)}. Lo que compres
        desde el {formatDayLongMonth(addDays(card.next_cutoff_on, 1))} pasa al siguiente.
      </p>
    </CardSection>
  );
}

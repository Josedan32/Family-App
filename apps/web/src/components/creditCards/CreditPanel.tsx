import { moneyGap, type CreditCard } from "@/lib/creditCards";
import { formatMoney } from "@/lib/money";

import { CardSection, FigureRow } from "./CardSection";

/** What can still be spent, and the debt split by when it has to be paid. */
export function CreditPanel({ card, withLimit = false }: { card: CreditCard; withLimit?: boolean }) {
  const money = (amount: number) => formatMoney(amount, card.currency).replace("-", "−");
  const thisMonth = card.remaining_minimum_minor;
  const later = moneyGap(card.total_debt_minor, thisMonth);
  // Each amount is its own share: the browser divides the width, not the money.
  const parts = [
    { part: "month", amount: thisMonth, className: "bg-debt" },
    { part: "later", amount: later, className: "bg-debt opacity-45" },
    { part: "free", amount: card.available_minor, className: "" },
  ].filter(({ amount }) => amount > 0);

  return (
    <CardSection title="Cupo disponible" value={money(card.available_minor)}>
      <div
        role="img"
        aria-label={`Debes ${money(card.total_debt_minor)} de un cupo de ${money(card.credit_limit_minor)}`}
        className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-surface-sunken"
      >
        {parts.map(({ part, amount, className }) => (
          <span key={part} className={className} style={{ flexGrow: amount }} />
        ))}
      </div>
      <dl className="flex flex-col gap-2">
        {withLimit ? <FigureRow label="Cupo total" value={money(card.credit_limit_minor)} /> : null}
        <FigureRow label="Este mes" value={money(thisMonth)} swatch="bg-debt" />
        <FigureRow label="Más adelante" value={money(later)} swatch="bg-debt opacity-45" />
        <FigureRow strong label="Toda la deuda" value={money(card.total_debt_minor)} />
      </dl>
    </CardSection>
  );
}

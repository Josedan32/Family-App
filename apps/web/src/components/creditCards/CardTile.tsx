import type { CreditCard } from "@/lib/creditCards";

import { StandingPill } from "./StandingPill";

/** Shared with the carousel, which snaps and scrolls by these. */
export const CARD_TILE_WIDTH = 300;
export const CARD_TILE_GAP = 12;

/** Which card, not how much: the figures are right below, for the chosen one. */
export function CardTile({
  card,
  today,
  selected,
  onSelect,
}: {
  card: CreditCard;
  today: string;
  selected?: boolean;
  onSelect?: () => void;
}) {
  return (
    <div
      role="group"
      aria-label={card.nickname}
      aria-current={selected ? "true" : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onClick={onSelect}
      onKeyDown={
        onSelect
          ? (event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect();
              }
            }
          : undefined
      }
      className={`flex flex-none snap-center flex-col gap-0.5 rounded-2xl border bg-surface px-3.5 py-2.5 ${
        selected ? "border-brand ring-1 ring-brand" : "border-border"
      }`}
      style={{ width: CARD_TILE_WIDTH }}
    >
      <span className="truncate font-bold">{card.nickname}</span>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <span className="min-w-0 truncate text-sm text-text-muted">{card.bank_label}</span>
        <StandingPill card={card} today={today} />
      </div>
    </div>
  );
}

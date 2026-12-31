"use client";

import { useRef } from "react";

import { MoneyDisplay } from "@/components/finance/MoneyDisplay";
import { IconChevronLeft, IconChevronRight, IconPlus } from "@/components/ui/Icons";
import type { CreditCard } from "@/lib/creditCards";

const FINISHES = ["silver", "rose", "graphite", "gold"];
/** A card keeps its colour wherever it is shown: it goes by its place in the list. */
export const finishFor = (place: number) => FINISHES[Math.max(place, 0) % FINISHES.length];

const SWIPE_PX = 40;
/** How many peek from behind the front one. */
const BEHIND = 2;

function Network({ network }: { network: CreditCard["network"] }) {
  if (network === "visa") return <span className="text-[1.375rem] font-extrabold italic">VISA</span>;
  if (network === "amex") return <span className="text-lg font-extrabold">AMEX</span>;
  if (network === "mastercard") {
    return (
      <span role="img" aria-label="Mastercard" className="flex">
        <span className="h-7 w-7 rounded-full bg-[#eb001b]" />
        <span className="-ml-3 h-7 w-7 rounded-full bg-[#f79e1b] opacity-90" />
      </span>
    );
  }
  return <span />;
}

export function CardFace({ card, finish, holder }: { card: CreditCard; finish: string; holder?: string }) {
  return (
    <div data-finish={finish} className="card-face flex h-full flex-col justify-between rounded-2xl p-4">
      <div className="flex items-center justify-between gap-2">
        <Network network={card.network} />
        <span aria-hidden="true" className="card-chip flex-none" />
      </div>
      <p className="tabular whitespace-nowrap text-lg font-semibold">
        •••• •••• •••• {card.last_four ?? "••••"}
      </p>
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0">
          {holder ? <p className="truncate text-xs font-semibold uppercase">{holder}</p> : null}
          <p className="truncate text-sm font-bold">{card.nickname}</p>
          <p className="truncate text-xs opacity-70">{card.bank_label}</p>
        </div>
        {card.expires ? (
          <p className="flex-none text-xs">
            <span className="opacity-60">Vence </span>
            <span className="tabular font-semibold">{card.expires}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** The member's cards as they sit in a wallet: one in front, the rest behind. */
export function CardDeck({
  cards,
  selectedId,
  onSelect,
  holder,
  onAdd,
}: {
  cards: CreditCard[];
  selectedId: string;
  onSelect: (id: string) => void;
  holder?: string;
  onAdd?: () => void;
}) {
  const pressedAt = useRef<number | null>(null);
  const swiped = useRef(false);
  const front = Math.max(cards.findIndex((card) => card.id === selectedId), 0);
  const selected = cards[front];
  const turn = (by: number) => onSelect(cards[(front + by + cards.length) % cards.length].id);
  const many = cards.length > 1;

  return (
    <div className="hub-card flex flex-col items-center gap-4 p-4">
      <div className="card-deck relative w-full max-w-[20rem] touch-pan-y select-none">
        {/* Gives the deck the height of a card lying down (ID-1, 1.586:1). */}
        <div aria-hidden="true" className={`aspect-[1.586/1] ${many ? "mr-9" : ""}`} />
        {cards.map((card, index) => {
          const behind = (index - front + cards.length) % cards.length;
          const depth = Math.min(behind, BEHIND);
          return (
            <div
              key={card.id}
              role="group"
              aria-label={card.nickname}
              aria-current={behind === 0 ? "true" : undefined}
              data-front={behind === 0}
              tabIndex={0}
              onClick={() => {
                if (!swiped.current) onSelect(card.id);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(card.id);
                }
              }}
              onPointerDown={(event) => {
                pressedAt.current = event.clientX;
                swiped.current = false;
              }}
              onPointerUp={(event) => {
                const from = pressedAt.current;
                pressedAt.current = null;
                if (from === null || !many) return;
                const moved = event.clientX - from;
                if (Math.abs(moved) < SWIPE_PX) return;
                swiped.current = true;
                turn(moved < 0 ? 1 : -1);
              }}
              className={`card-slot absolute inset-y-0 left-0 origin-right cursor-pointer rounded-2xl ${
                many ? "right-9" : "right-0"
              }`}
              style={{
                transform: `translateX(${depth * 1.125}rem) scale(${1 - depth * 0.07})`,
                zIndex: cards.length - behind,
                opacity: behind > BEHIND ? 0 : 1,
              }}
            >
              <CardFace card={card} finish={finishFor(index)} holder={holder} />
            </div>
          );
        })}
      </div>

      <div className="flex w-full max-w-[20rem] items-end justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <span className="text-xs text-text-muted">Deuda de la tarjeta</span>
          <MoneyDisplay
            amountMinor={selected.total_debt_minor}
            currency={selected.currency}
            className="text-[1.75rem] font-bold"
          />
        </div>
        {many ? (
          <div className="flex flex-none">
            {([[-1, "Tarjeta anterior", IconChevronLeft], [1, "Tarjeta siguiente", IconChevronRight]] as const).map(
              ([by, name, Icon]) => (
                <button
                  key={name}
                  type="button"
                  aria-label={name}
                  onClick={() => turn(by)}
                  className="hub-press flex h-11 w-11 items-center justify-center rounded-full text-lg text-text-muted"
                >
                  <Icon />
                </button>
              ),
            )}
          </div>
        ) : null}
      </div>

      {many ? (
        <div aria-hidden="true" className="flex w-full max-w-[20rem] gap-1.5">
          {cards.map((card, index) => (
            <span
              key={card.id}
              className={`h-1.5 rounded-full transition-[width] duration-300 ${
                index === front ? "w-6 bg-brand" : "w-1.5 bg-border"
              }`}
            />
          ))}
        </div>
      ) : null}

      {onAdd ? (
        <button
          type="button"
          onClick={onAdd}
          className="hub-press flex min-h-11 w-full max-w-[20rem] items-center justify-center gap-2 rounded-xl border border-border bg-surface-sunken text-sm font-semibold"
        >
          <IconPlus />
          Agregar tarjeta
        </button>
      ) : null}
    </div>
  );
}

import type { components } from "@/lib/api/generated/schema";

import { daysBetween } from "./dates";
import { formatMoney } from "./money";

type Schemas = components["schemas"];
export type CreditCard = Schemas["OwnCreditCardResponse"];
export type CreditCardDetail = Schemas["CreditCardDetailResponse"];
export type CreditCardStatement = Schemas["CreditCardStatementResponse"];
export type CreditCardStatementDetail = Schemas["CreditCardStatementDetailResponse"];
export type CreditCardStatementBreakdown = Schemas["StatementBreakdownResponse"];
export type CreditCardPurchase = Schemas["CreditCardPurchaseResponse"];
export type CreditCardPayment = Schemas["CreditCardPaymentResponse"];
export type CreditCardQuote = Schemas["CreditCardQuoteResponse"];
export type CreditCardSummary = Schemas["CreditCardSummaryResponse"];

export type CardStanding = "cancelled" | "new" | "paid" | "overdue" | "due_soon" | "due";

/** The design proposes five days; change it here only. */
export const DUE_SOON_DAYS = 5;

/** Standing comes from what is left of the latest minimum payment and its
 *  limit date: once covered, the month is paid. Nothing about it is stored. */
export function cardStanding(card: CreditCard, today: string): CardStanding {
  if (card.status === "cancelled") return "cancelled";
  if (!card.latest_statement || !card.payment_due_on) return "new";
  if (card.remaining_minimum_minor === 0) return "paid";
  const days = daysBetween(today, card.payment_due_on);
  if (days < 0) return "overdue";
  return days <= DUE_SOON_DAYS ? "due_soon" : "due";
}

/** What the latest statement asks for: the bank's figure once confirmed. */
export function billedMinimum(statement: CreditCardStatement): number {
  return statement.confirmed_minimum_minor ?? statement.minimum_payment_minor;
}

/** The bank's total once confirmed, or the calculated one. */
export function statementTotal(statement: CreditCardStatement): number {
  return statement.confirmed_total_minor ?? statement.closing_balance_minor;
}

/** Dated by the cut-off of a statement whose figures the bank confirmed: they
 *  already include it, unless the bank left it for the next one. */
export function inConfirmedStatement(card: CreditCard, day: string): boolean {
  const last = card.latest_statement;
  return last !== null && last.confirmed_at !== null && day !== "" && day <= last.cycle_ends_on;
}

export function newestFirst<Statement extends CreditCardStatement>(
  statements: Statement[],
): Statement[] {
  return [...statements].sort((a, b) => b.cycle_ends_on.localeCompare(a.cycle_ends_on));
}

export function standingLabel(card: CreditCard, today: string): string {
  switch (cardStanding(card, today)) {
    case "cancelled":
      return "Cancelada";
    case "new":
      return "Sin extracto";
    case "paid":
      return card.latest_statement && billedMinimum(card.latest_statement) === 0
        ? "Nada por pagar"
        : "Pagado este mes";
    case "overdue":
      return "En mora";
    default: {
      const days = daysBetween(today, card.payment_due_on ?? today);
      if (days === 0) return "Vence hoy";
      return days === 1 ? "Vence mañana" : `Vence en ${days} días`;
    }
  }
}

/** The card to pay soonest first; then the ones already paid, then the new. */
export function byNearestDue(cards: CreditCard[]): CreditCard[] {
  const rank = (card: CreditCard) =>
    `${card.remaining_minimum_minor > 0 ? 0 : 1}${card.payment_due_on ?? "9999-12-31"}`;
  return [...cards].sort((a, b) => rank(a).localeCompare(rank(b)));
}

/**
 * The only arithmetic on money in the client, and only to be read: what is
 * missing to be up to date, the difference with the bank or with the statement
 * before, and the debt due later. The API sends both amounts, as integers, but not how far apart they
 * are. Never send its result back.
 */
export function moneyGap(amountMinor: number, otherMinor: number): number {
  return amountMinor - otherMinor;
}

export interface BankFigures {
  minimumMinor: number;
  totalMinor: number;
  dueOn: string;
}

/** What the bank says against what was calculated. Null when they agree. */
export function bankDifference(
  bank: BankFigures,
  statement: CreditCardStatement,
  currency: string,
): string | null {
  const versus = (gap: number) =>
    `${formatMoney(Math.abs(gap), currency)} ${gap > 0 ? "más" : "menos"} que el estimado.`;
  const minimum = moneyGap(bank.minimumMinor, statement.minimum_payment_minor);
  if (minimum !== 0) return `Tu banco cobra ${versus(minimum)}`;
  const total = moneyGap(bank.totalMinor, statement.closing_balance_minor);
  if (total !== 0) return `El total de tu banco es ${versus(total)}`;
  return bank.dueOn === statement.payment_due_on ? null : "Mismo valor, con la fecha de tu banco.";
}

/** A purchase or payment that counts on or before the latest cutoff sits
 *  inside a closed statement and can no longer be deleted. ISO dates compare
 *  as text. */
export function isBilled(countsOn: string, statement: CreditCardStatement | null): boolean {
  return statement !== null && countsOn <= statement.cycle_ends_on;
}

export interface TileBox {
  left: number;
  width: number;
}

/** The scrollLeft at which a `snap-center` tile rests in the viewport. */
export function snapCenterLeft(tile: TileBox, viewportWidth: number): number {
  return tile.left + tile.width / 2 - viewportWidth / 2;
}

/** Which tile a snap-scrolling carousel is centred on: the one whose centre
 *  is nearest the centre of the viewport. */
export function nearestTileIndex(
  tiles: TileBox[],
  scrollLeft: number,
  viewportWidth: number,
): number {
  const viewportCentre = scrollLeft + viewportWidth / 2;
  let nearest = 0;
  let nearestDistance = Infinity;
  tiles.forEach((tile, index) => {
    const distance = Math.abs(tile.left + tile.width / 2 - viewportCentre);
    if (distance < nearestDistance) {
      nearest = index;
      nearestDistance = distance;
    }
  });
  return nearest;
}

/** Whole percent of the limit in use, kept inside the bar: 0 to 100. */
export function usedLimitPercent(ratio: number): number {
  return Math.min(Math.max(Math.round(ratio * 100), 0), 100);
}

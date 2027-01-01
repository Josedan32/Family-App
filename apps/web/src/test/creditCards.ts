import type {
  CreditCard,
  CreditCardDetail,
  CreditCardPayment,
  CreditCardPurchase,
  CreditCardStatementBreakdown,
  CreditCardStatementDetail,
} from "@/lib/creditCards";

export function makeStatement(
  over: Partial<CreditCardStatementDetail> = {},
): CreditCardStatementDetail {
  return {
    id: "s1",
    cycle_starts_on: "2026-08-16",
    cycle_ends_on: "2026-09-15",
    opening_balance_minor: 1_120_000,
    purchases_total_minor: 905_400,
    installments_due_minor: 180_000,
    interest_charged_minor: 36_900,
    fees_total_minor: 0,
    payments_total_minor: 400_000,
    closing_balance_minor: 1_842_300,
    minimum_payment_minor: 184_230,
    payment_due_on: "2026-10-02",
    credit_balance_minor: 0,
    confirmed_minimum_minor: null,
    confirmed_total_minor: null,
    confirmed_due_on: null,
    confirmed_at: null,
    breakdown: null,
    ...over,
  };
}

/** Its limit date follows the statement's unless one is given, as in the API. */
export function makeCard(over: Partial<CreditCard> = {}): CreditCard {
  const statement = over.latest_statement === undefined ? makeStatement() : over.latest_statement;
  return {
    id: "c1",
    nickname: "Visa del día a día",
    bank_label: "Banco de ejemplo",
    credit_limit_minor: 8_000_000,
    interest_rate_monthly_pct: 1.89,
    minimum_payment_pct: 10,
    minimum_payment_floor_minor: 50_000,
    statement_cutoff_day: 15,
    payment_due_days: 17,
    status: "active",
    minimum_method: "percentage",
    interest_from_purchase: false,
    advance_rate_monthly_pct: null,
    management_fee_minor: null,
    network: null,
    last_four: null,
    expires: null,
    currency: "COP",
    outstanding_minor: 1_842_300,
    remaining_minimum_minor: 184_230,
    current_cycle_balance_minor: 624_900,
    deferred_minor: 0,
    available_minor: 5_532_800,
    credit_used_ratio: 0.31,
    total_debt_minor: 2_467_200,
    payment_due_on: statement?.confirmed_due_on ?? statement?.payment_due_on ?? null,
    next_cutoff_on: "2026-10-15",
    next_statement_minor: 624_900,
    ...over,
    latest_statement: statement,
  };
}

export function makePurchase(over: Partial<CreditCardPurchase> = {}): CreditCardPurchase {
  const purchasedOn = over.purchased_on ?? "2026-09-26";
  return {
    id: "p1",
    description: "Mercado",
    category_id: null,
    amount_minor: 184_900,
    purchased_on: purchasedOn,
    counts_on: purchasedOn,
    installments_total: null,
    installment_amount_minor: null,
    first_installment_on: null,
    kind: "purchase",
    monthly_rate_pct: 1.89,
    remaining_minor: 0,
    installments_billed: 0,
    ...over,
  };
}

export function makeDetail(
  over: Partial<CreditCardDetail> = {},
): CreditCardDetail {
  const card = makeCard(over);
  return {
    ...card,
    purchases: over.purchases ?? [],
    payments: over.payments ?? ([] as CreditCardPayment[]),
    statements: over.statements ?? (card.latest_statement ? [{ breakdown: null, ...card.latest_statement }] : []),
  };
}

export function makeBreakdown(
  over: Partial<CreditCardStatementBreakdown> = {},
): CreditCardStatementBreakdown {
  const category = (name: string, amount_minor: number, share_bp: number) => ({
    category_id: name, name, amount_minor, share_bp,
  });
  return {
    spent_minor: 447_000,
    bank_minor: 33_000,
    interest_minor: 18_000,
    fees_minor: 15_000,
    categories: [
      category("Mercado", 170_000, 3_803),
      category("Restaurantes", 94_000, 2_103),
      category("Suscripciones", 62_000, 1_387),
      category("Transporte", 49_000, 1_096),
      category("Hogar", 40_000, 895),
      category("Salud", 32_000, 716),
    ],
    ...over,
  };
}

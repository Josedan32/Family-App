import { describe, expect, it } from "vitest";

import {
  NO_CARD_FILTERS,
  cardStanding,
  cardStandingLook,
  cardStatusCounts,
  filterCards,
  installmentsBilled,
  isBilled,
  nearestTileIndex,
  snapCenterLeft,
  usedLimitPercent,
  type CreditCard,
  type CreditCardPurchase,
  type CreditCardStatement,
} from "../creditCards";

const statement: CreditCardStatement = {
  id: "s1",
  cycle_starts_on: "2026-08-16",
  cycle_ends_on: "2026-09-15",
  opening_balance_minor: 0,
  purchases_total_minor: 0,
  installments_due_minor: 0,
  interest_charged_minor: 0,
  payments_total_minor: 0,
  closing_balance_minor: 1_842_300,
  minimum_payment_minor: 184_230,
  payment_due_on: "2026-10-02",
};

const card: CreditCard = {
  id: "c1",
  nickname: "Visa del día a día",
  bank_label: "Bancolombia",
  credit_limit_minor: 8_000_000,
  interest_rate_monthly_pct: 1.89,
  minimum_payment_pct: 10,
  minimum_payment_floor_minor: 50_000,
  statement_cutoff_day: 15,
  payment_due_days: 17,
  status: "active",
  currency: "COP",
  outstanding_minor: 1_842_300,
  remaining_minimum_minor: 184_230,
  current_cycle_balance_minor: 624_900,
  deferred_minor: 0,
  available_minor: 5_532_800,
  credit_used_ratio: 0.31,
  latest_statement: statement,
};

describe("cardStanding", () => {
  it("is due soon within five days of the limit date", () => {
    expect(cardStanding(card, "2026-09-30")).toBe("due_soon");
    expect(cardStanding(card, "2026-09-27")).toBe("due_soon");
  });

  it("is up to date when the limit date is further than five days away", () => {
    expect(cardStanding(card, "2026-09-26")).toBe("up_to_date");
  });

  it("is overdue once the limit date passed with a balance", () => {
    expect(cardStanding(card, "2026-10-03")).toBe("overdue");
  });

  it("is paid with nothing left of its statement, even past the limit date", () => {
    const paid = { ...card, outstanding_minor: 0, remaining_minimum_minor: 0 };
    expect(cardStanding(paid, "2026-09-30")).toBe("paid");
    expect(cardStanding(paid, "2026-12-01")).toBe("paid");
    expect(cardStandingLook("paid").label).toBe("Pagada");
  });

  it("is up to date once the minimum is covered, even past the limit date", () => {
    const covered = { ...card, outstanding_minor: 1_658_070, remaining_minimum_minor: 0 };
    expect(cardStanding(covered, "2026-09-30")).toBe("up_to_date");
    expect(cardStanding(covered, "2026-10-03")).toBe("up_to_date");
  });

  it("is up to date before any statement exists", () => {
    expect(cardStanding({ ...card, latest_statement: null }, "2026-09-30")).toBe("up_to_date");
  });

  it("is cancelled whatever else is true", () => {
    expect(cardStanding({ ...card, status: "cancelled" }, "2026-10-03")).toBe("cancelled");
  });
});

describe("filtering", () => {
  const cancelled: CreditCard = { ...card, id: "c2", status: "cancelled", outstanding_minor: 0, remaining_minimum_minor: 0 };
  const overdue: CreditCard = {
    ...card,
    id: "c3",
    nickname: "Viajes",
    latest_statement: { ...statement, payment_due_on: "2026-09-20" },
  };
  const all = [card, cancelled, overdue];

  it("counts every standing", () => {
    expect(cardStatusCounts(all, "2026-09-30")).toEqual({
      all: 3,
      active: 2,
      due_soon: 1,
      overdue: 1,
      cancelled: 1,
    });
  });

  it("counts a paid card as active only", () => {
    const paid = { ...overdue, outstanding_minor: 0, remaining_minimum_minor: 0 };
    expect(cardStatusCounts([paid], "2026-09-30")).toMatchObject({
      active: 1,
      due_soon: 0,
      overdue: 0,
    });
  });

  it("shows active cards by default, nearest limit date first", () => {
    const ids = filterCards(all, NO_CARD_FILTERS, "2026-09-30").map((c) => c.id);
    expect(ids).toEqual(["c3", "c1"]);
  });

  it("sorts by outstanding balance, highest first", () => {
    const big = { ...card, id: "c4", outstanding_minor: 9_000_000 };
    const ids = filterCards([card, big], { status: "all", sort: "outstanding" }, "2026-09-30").map(
      (c) => c.id,
    );
    expect(ids).toEqual(["c4", "c1"]);
  });

  it("puts cards without a statement last when sorting by limit date", () => {
    const fresh = { ...card, id: "c5", latest_statement: null, outstanding_minor: 0, remaining_minimum_minor: 0 };
    const ids = filterCards([fresh, card], { status: "all", sort: "due" }, "2026-09-30").map(
      (c) => c.id,
    );
    expect(ids).toEqual(["c1", "c5"]);
  });
});

describe("isBilled", () => {
  it("treats the cutoff day itself as billed", () => {
    expect(isBilled("2026-09-15", statement)).toBe(true);
    expect(isBilled("2026-09-16", statement)).toBe(false);
  });

  it("treats everything as open before the first statement", () => {
    expect(isBilled("2020-01-01", null)).toBe(false);
  });
});

describe("installmentsBilled", () => {
  const purchase: CreditCardPurchase = {
    id: "p1",
    description: "Colchón",
    category_id: null,
    amount_minor: 1_080_000,
    purchased_on: "2026-06-12",
    installments_total: 6,
    installment_amount_minor: 180_000,
    first_installment_on: "2026-07-15",
    counts_on: "2026-06-12",
  };

  it("counts installments scheduled on or before the latest cutoff", () => {
    expect(installmentsBilled(purchase, statement)).toBe(3);
  });

  it("counts none of a plan that only counts after the latest cutoff", () => {
    const late = { ...purchase, counts_on: "2026-09-16" };
    expect(installmentsBilled(late, statement)).toBe(0);
    // Four due dates have passed by the next cutoff; all four are billed there.
    expect(installmentsBilled(late, { ...statement, cycle_ends_on: "2026-10-15" })).toBe(4);
  });

  it("never exceeds the plan length", () => {
    const late = { ...statement, cycle_ends_on: "2027-12-15" };
    expect(installmentsBilled(purchase, late)).toBe(6);
  });

  it("is zero before the first statement or for a single payment", () => {
    expect(installmentsBilled(purchase, null)).toBe(0);
    expect(installmentsBilled({ ...purchase, installments_total: null }, statement)).toBe(0);
  });
});

describe("snapCenterLeft", () => {
  it("is the scrollLeft that centres a tile in the viewport", () => {
    expect(snapCenterLeft({ left: 16, width: 300 }, 360)).toBe(-14);
    expect(snapCenterLeft({ left: 328, width: 300 }, 360)).toBe(298);
  });
});

describe("nearestTileIndex", () => {
  const tiles = [
    { left: 16, width: 300 },
    { left: 328, width: 300 },
    { left: 640, width: 300 },
  ];

  it("picks the tile whose centre is nearest the viewport centre", () => {
    expect(nearestTileIndex(tiles, 0, 360)).toBe(0);
    expect(nearestTileIndex(tiles, 298, 360)).toBe(1);
    expect(nearestTileIndex(tiles, 620, 360)).toBe(2);
  });

  it("switches at the midpoint between two centres", () => {
    expect(nearestTileIndex(tiles, 130, 360)).toBe(0);
    expect(nearestTileIndex(tiles, 150, 360)).toBe(1);
  });

  it("never leaves the list", () => {
    expect(nearestTileIndex(tiles, 5000, 360)).toBe(2);
    expect(nearestTileIndex(tiles, -400, 360)).toBe(0);
  });

  it("stays at zero for an empty list", () => {
    expect(nearestTileIndex([], 600, 360)).toBe(0);
  });
});

describe("usedLimitPercent", () => {
  it("rounds the ratio to a whole percent", () => {
    expect(usedLimitPercent(0.314)).toBe(31);
  });

  it("clamps to 0..100", () => {
    expect(usedLimitPercent(-0.2)).toBe(0);
    expect(usedLimitPercent(1.4)).toBe(100);
  });
});

import { describe, expect, it } from "vitest";

import { makeCard, makeStatement } from "@/test/creditCards";

import {
  billedMinimum,
  byNearestDue,
  cardStanding,
  isBilled,
  moneyGap,
  nearestTileIndex,
  snapCenterLeft,
  standingLabel,
  usedLimitPercent,
} from "../creditCards";

const statement = makeStatement();
const card = makeCard();

describe("cardStanding", () => {
  it("is due soon within five days of the limit date", () => {
    expect(cardStanding(card, "2026-09-30")).toBe("due_soon");
    expect(cardStanding(card, "2026-09-27")).toBe("due_soon");
  });

  it("is only due further away", () => {
    expect(cardStanding(card, "2026-09-26")).toBe("due");
  });

  it("is overdue once the limit date passed with something left to pay", () => {
    expect(cardStanding(card, "2026-10-03")).toBe("overdue");
  });

  it("goes by the bank's limit date when it was confirmed", () => {
    expect(cardStanding({ ...card, payment_due_on: "2026-10-05" }, "2026-10-03")).toBe("due_soon");
  });

  it("is paid once the minimum is covered, even past the limit date", () => {
    const covered = { ...card, remaining_minimum_minor: 0 };
    expect(cardStanding(covered, "2026-09-30")).toBe("paid");
    expect(cardStanding(covered, "2026-10-03")).toBe("paid");
  });

  it("is new before any statement exists", () => {
    const fresh = makeCard({ latest_statement: null, remaining_minimum_minor: 0 });
    expect(cardStanding(fresh, "2026-09-30")).toBe("new");
  });

  it("is cancelled whatever else is true", () => {
    expect(cardStanding({ ...card, status: "cancelled" }, "2026-10-03")).toBe("cancelled");
  });
});

describe("standingLabel", () => {
  it.each([
    ["2026-09-22", "Vence en 10 días"],
    ["2026-10-01", "Vence mañana"],
    ["2026-10-02", "Vence hoy"],
    ["2026-10-03", "En mora"],
  ])("on %s says %s", (today, label) => {
    expect(standingLabel(card, today)).toBe(label);
  });

  it("says this month is paid", () => {
    expect(standingLabel({ ...card, remaining_minimum_minor: 0 }, "2026-10-03")).toBe(
      "Pagado este mes",
    );
  });

  it("does not call paid a statement that asked for nothing", () => {
    const nothing = makeCard({
      remaining_minimum_minor: 0,
      latest_statement: makeStatement({ minimum_payment_minor: 0 }),
    });
    expect(standingLabel(nothing, "2026-10-01")).toBe("Nada por pagar");
  });

  it("names a card without a statement and a cancelled one", () => {
    expect(standingLabel(makeCard({ latest_statement: null }), "2026-10-01")).toBe("Sin extracto");
    expect(standingLabel({ ...card, status: "cancelled" }, "2026-10-01")).toBe("Cancelada");
  });
});

describe("billedMinimum", () => {
  it("is the bank's when it was confirmed, or the calculated one", () => {
    expect(billedMinimum(statement)).toBe(184_230);
    expect(billedMinimum({ ...statement, confirmed_minimum_minor: 190_000 })).toBe(190_000);
    expect(billedMinimum({ ...statement, confirmed_minimum_minor: 0 })).toBe(0);
  });
});

describe("byNearestDue", () => {
  const due = (id: string, payment_due_on: string | null, left = 100) =>
    makeCard({ id, payment_due_on, remaining_minimum_minor: left });

  it("puts first the card to pay soonest, then the paid ones, then the new ones", () => {
    const cards = [
      due("new", null, 0),
      due("paid", "2026-09-20", 0),
      due("later", "2026-11-10"),
      due("sooner", "2026-10-02"),
    ];
    expect(byNearestDue(cards).map((c) => c.id)).toEqual(["sooner", "later", "paid", "new"]);
    expect(cards[0].id).toBe("new");
  });
});

describe("moneyGap", () => {
  it("is the exact difference of two integer amounts", () => {
    expect(moneyGap(650_000, 200_001)).toBe(449_999);
    expect(moneyGap(200_001, 650_000)).toBe(-449_999);
    expect(moneyGap(5, 5)).toBe(0);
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

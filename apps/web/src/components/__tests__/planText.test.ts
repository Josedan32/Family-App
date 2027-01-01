import { describe, expect, it } from "vitest";

import { planLine, planSection } from "@/test/plan";

import { dayText, standing, verbFor, whenText } from "../plan/planText";
import { suggestedLine, type SectionKind } from "../plan/usePlan";

const at = { today: "2027-01-08", month: "2027-01", currency: "COP" };
const words = (kind: SectionKind, over: Parameters<typeof planLine>[0]) => {
  const { text, tone } = standing(kind, planLine(over), at);
  return [text.replace(/\u00a0/g, " "), tone];
};

describe("where a line stands", () => {
  it.each([
    ["2027-01-06", "Venció hace 2 días", "bad"],
    ["2027-01-07", "Venció ayer", "bad"],
    ["2027-01-08", "Vence hoy", "plain"],
    ["2027-01-09", "Vence mañana", "plain"],
    ["2027-01-15", "Vence en 7 días", "plain"],
    ["2027-01-16", "Vence el 16 ene", "plain"],
    [null, "Sin día", "plain"],
  ])("says when a bill of %s falls due", (due_on, text, tone) => {
    expect(words("bill", { due_on })).toEqual([text, tone]);
  });

  it("says it was paid, and that it was by card", () => {
    const movement = {
      source: "card_purchase", id: "m", kind: "expense", name: "X", amount_minor: 1,
      occurred_on: "2027-01-03", payment_method: "card", category: null, subcategory: null,
    } as const;
    expect(words("bill", { done: true, done_on: "2027-01-03", movements: [movement] })).toEqual([
      "Pagado el 3 ene con tarjeta", "ok",
    ]);
  });

  it("speaks of the month before for what arrives at its end", () => {
    const salary = { counts_next_month: true, due_day: 30, due_on: "2026-12-30" };
    expect(words("income", salary)).toEqual(["Llega a fin de diciembre", "plain"]);
    expect(dayText(planLine(salary))).toBe("Fin de mes");
  });

  it.each([
    [{ remaining_minor: 5_000 }, "Puedes gastar $ 5.000", "plain"],
    [{ near: true }, "Cerca del límite", "near"],
    [{ over_minor: 2_000, near: true }, "Te pasaste por $ 2.000", "bad"],
    [{ is_reserved: true }, "Reservado, no hay que anotarlo", "plain"],
  ])("says what is left to spend", (over, text, tone) => {
    expect(words("spend", over)).toEqual([text, tone]);
  });

  it("offers what is left to do, and nothing once done", () => {
    expect(verbFor("save", planLine({}))).toBe("Aportar");
    expect(verbFor("bill", planLine({ done: true }))).toBeNull();
    expect(verbFor("spend", planLine({}))).toBeNull();
  });

  it("says when a line comes up", () => {
    expect(whenText(planLine({ starts_month: "2027-01", due_day: 5 }))).toBe(
      "Cada mes, el día 5.",
    );
    expect(whenText(planLine({ starts_month: "2027-01", months: [6, 12] }))).toBe(
      "En junio y diciembre.",
    );
    expect(whenText(planLine({ starts_month: "2027-01", ends_month: "2027-01" }))).toBe(
      "Solo en enero.",
    );
  });
});

describe("the line a movement goes to", () => {
  const food = { id: "c1", name: "Comida", icon: null };
  const market = planLine({ source_id: "market", category: food });
  const delivery = planLine({
    source_id: "delivery", category: food, subcategory: { id: "s1", name: "Domicilios" },
  });
  const bill = planLine({ source_id: "bill", category: food });

  it("prefers the subcategory, and never guesses a bill", () => {
    const sections = [
      planSection("bill", [bill]), planSection("spend", [market, delivery]),
    ];
    expect(suggestedLine(sections, "expense", "c1", null)?.source_id).toBe("market");
    expect(suggestedLine(sections, "expense", "c1", "s1")?.source_id).toBe("delivery");
    expect(suggestedLine(sections, "expense", "c2", null)).toBeNull();
    expect(suggestedLine([planSection("bill", [bill])], "expense", "c1", null)).toBeNull();
  });

  it("does not choose between two", () => {
    const sections = [planSection("spend", [market, { ...market, source_id: "other" }])];
    expect(suggestedLine(sections, "expense", "c1", null)).toBeNull();
  });
});

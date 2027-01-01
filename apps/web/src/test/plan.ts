import type { MonthPlan, PlanLine, PlanSection, SectionKind } from "@/components/plan/usePlan";

export function planLine(over: Partial<PlanLine> = {}): PlanLine {
  const line: PlanLine = {
    key: "", source: "plan", source_id: "l1", name: "Arriendo", planned_minor: 800_000,
    real_minor: 0, remaining_minor: 800_000, over_minor: 0, used_bp: 0, counted_minor: 0,
    due_on: null, done: false, done_on: null, late: false, near: false, is_estimate: false,
    movements: [], goal: null, due_day: null, starts_month: "2027-01", ends_month: null,
    months: null, counts_next_month: false, is_reserved: false, category: null,
    subcategory: null, ...over,
  };
  return { ...line, key: over.key ?? `${line.source}:${line.source_id}` };
}

const NAMES: Record<SectionKind, string> = {
  income: "Entra", bill: "Fijos", debt: "Deudas", spend: "Vives y disfrutas", save: "Ahorro",
};

export function planSection(
  kind: SectionKind, lines: PlanLine[] = [], over: Partial<PlanSection> = {},
): PlanSection {
  return { id: kind, name: NAMES[kind], kind, total_minor: 0, lines, ...over };
}

export function monthPlan(over: Partial<MonthPlan> = {}): MonthPlan {
  return {
    period: "2027-01", currency: "COP", today: "2027-01-08", starts_month: "2027-01",
    sections: (["income", "bill", "debt", "spend", "save"] as const).map((k) => planSection(k)),
    unplanned: [], unplanned_income_minor: 0, unplanned_expenses_minor: 0, left_minor: 0,
    done_count: 0, total_count: 0, pending_minor: 0, next: null, ...over,
  };
}

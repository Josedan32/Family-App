import { daysBetween, formatDayMonth } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { monthLabel, shiftMonth } from "@/lib/months";

import type { PlanLine, SectionKind } from "./usePlan";

export type Tone = "plain" | "ok" | "near" | "bad";

/** "2027-01" → "enero". */
export const monthName = (month: string) => monthLabel(month).split(" ")[0].toLowerCase();
export const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);

export const KIND_LABEL: Record<SectionKind, string> = {
  income: "Plata que entra",
  bill: "Pagos con fecha",
  debt: "Deudas y tarjetas",
  spend: "Gastos del día a día",
  save: "Ahorro",
};

export const VERB = { income: "Ya llegó", bill: "Pagar", debt: "Pagar", save: "Aportar" } as const;

export function verbFor(kind: SectionKind, line: PlanLine): string | null {
  return kind === "spend" || line.done ? null : VERB[kind];
}

const atMonthEnd = (line: PlanLine) => line.counts_next_month && (line.due_day ?? 0) >= 28;

export function dayText(line: PlanLine): string {
  if (atMonthEnd(line)) return "Fin de mes";
  const day = line.due_day ?? (line.due_on ? Number(line.due_on.slice(8)) : null);
  return day ? `Día ${day}` : "";
}

function dueText(due: string, today: string): { text: string; tone: Tone } {
  const left = daysBetween(today, due);
  if (left === -1) return { text: "Venció ayer", tone: "bad" };
  if (left < 0) return { text: `Venció hace ${-left} días`, tone: "bad" };
  if (left === 0) return { text: "Vence hoy", tone: "plain" };
  if (left === 1) return { text: "Vence mañana", tone: "plain" };
  return {
    text: left <= 7 ? `Vence en ${left} días` : `Vence el ${formatDayMonth(due)}`,
    tone: "plain",
  };
}

/** Where a line stands today, in a few words. */
export function standing(
  kind: SectionKind,
  line: PlanLine,
  { today, month, currency }: { today: string; month: string; currency: string },
): { text: string; tone: Tone } {
  const plain = (text: string) => ({ text, tone: "plain" as const });
  const last = line.movements.at(-1);
  if (kind === "income") {
    if (line.done && line.done_on) {
      return { text: `Llegó el ${formatDayMonth(line.done_on)}`, tone: "ok" };
    }
    if (atMonthEnd(line)) return plain(`Llega a fin de ${monthName(shiftMonth(month, -1))}`);
    return plain(line.due_on ? `Se espera el ${formatDayMonth(line.due_on)}` : "Sin día");
  }
  if (kind === "bill" || kind === "debt") {
    if (line.done) {
      const how = last?.payment_method === "card" ? " con tarjeta" : "";
      return {
        text: line.done_on ? `Pagado el ${formatDayMonth(line.done_on)}${how}` : "Pagado",
        tone: "ok",
      };
    }
    return line.due_on ? dueText(line.due_on, today) : plain("Sin día");
  }
  if (kind === "spend") {
    if (line.is_reserved) return plain("Reservado, no hay que anotarlo");
    if (line.over_minor > 0) {
      return { text: `Te pasaste por ${formatMoney(line.over_minor, currency)}`, tone: "bad" };
    }
    if (line.near) return { text: "Cerca del límite", tone: "near" };
    return plain(`Puedes gastar ${formatMoney(line.remaining_minor, currency)}`);
  }
  return plain(
    line.goal
      ? `Llevas ${formatMoney(line.goal.balance_minor, currency)} de ${formatMoney(line.goal.target_minor, currency)}`
      : "Sin meta",
  );
}

/** When a line of the plan comes up. */
export function whenText(line: PlanLine): string {
  const { starts_month: from, ends_month: to, months } = line;
  const often = months
    ? `En ${months.map((m) => monthName(`2000-${String(m).padStart(2, "0")}`)).join(", ").replace(/, ([^,]*)$/, " y $1")}`
    : from && to === from
      ? `Solo en ${monthName(from)}`
      : "Cada mes";
  const day = line.due_day ? `, el día ${line.due_day}` : "";
  const until = to && to !== from ? `, hasta ${monthLabel(to).toLowerCase()}` : "";
  return `${often}${day}${until}.${line.counts_next_month ? " Cuenta para el mes siguiente." : ""}`;
}

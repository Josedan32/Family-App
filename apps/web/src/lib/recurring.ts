import { addDays, addMonths } from "./dates";

export const RECURRING_RULES_KEY = ["recurring-rules"] as const;

export type RecurringFrequency = "monthly" | "biweekly";

export const RECURRING_FREQUENCIES: readonly { value: RecurringFrequency; label: string }[] = [
  { value: "monthly", label: "Mensual" },
  { value: "biweekly", label: "Quincenal" },
];

/** "once" and anything else an older version saved do not repeat. */
export function isRecurringFrequency(
  value: string | null | undefined,
): value is RecurringFrequency {
  return RECURRING_FREQUENCIES.some((option) => option.value === value);
}

export function frequencyLabel(value: string | null | undefined): string | undefined {
  return RECURRING_FREQUENCIES.find((option) => option.value === value)?.label;
}

/** "Quincenal" is two dates of every month, not every 14 days. */
function repeatingDays(frequency: RecurringFrequency, day: number): number[] {
  if (frequency === "monthly") return [day];
  if (day <= 15) return [day, day + 15];
  return day === 31 ? [15, 31] : [day - 15, day];
}

/**
 * The date the API creates the next one on, after a first movement on `first`:
 * mirrors its `recurring_dates.next_date`. Never before `today`.
 */
export function nextRecurringDate(
  frequency: RecurringFrequency,
  first: string,
  today: string,
): string {
  const dayAfter = addDays(first, 1);
  const earliest = dayAfter > today ? dayAfter : today;
  const days = repeatingDays(frequency, Number(first.slice(8)));
  const thisMonth = `${earliest.slice(0, 8)}01`;
  const dates = [thisMonth, addMonths(thisMonth, 1)].flatMap((start) => {
    const lastDay = addDays(addMonths(start, 1), -1);
    return days.map((day) => {
      const date = addDays(start, day - 1);
      return date < lastDay ? date : lastDay;
    });
  });
  // The last date of the next month is never too early, so one is always found.
  return dates.find((date) => date >= earliest) ?? earliest;
}

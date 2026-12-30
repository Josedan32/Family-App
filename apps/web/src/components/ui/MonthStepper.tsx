"use client";

import { useRef } from "react";

import { IconChevronLeft, IconChevronRight } from "@/components/ui/Icons";
import { currentMonth, monthLabel, shiftMonth, shortMonthLabel } from "@/lib/months";

/**
 * ‹ Septiembre 2026 › — step a month at a time, or tap the name for the
 * native month picker (iOS's own wheel beats anything custom). Future months
 * are navigable too, e.g. to plan or pre-register something ahead of time.
 */
export function MonthStepper({
  value,
  onChange,
}: {
  value: string;
  onChange: (month: string) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const latest = currentMonth();
  const isCurrent = value === latest;

  return (
    <div className="flex items-center rounded-2xl border border-border bg-surface p-1 shadow-sm md:gap-1">
      <button
        type="button"
        aria-label="Mes anterior"
        onClick={() => onChange(shiftMonth(value, -1))}
        className="flex h-11 w-11 flex-none items-center justify-center rounded-xl text-xl text-text-muted active:bg-surface-sunken"
      >
        <IconChevronLeft />
      </button>

      <div className="relative flex min-w-0 flex-1 flex-col items-center justify-center">
        <button
          type="button"
          onClick={() => {
            try {
              picker.current?.showPicker();
            } catch {
              picker.current?.focus();
            }
          }}
          aria-label={monthLabel(value)}
          className="min-h-11 whitespace-nowrap px-1 text-base font-semibold md:px-2"
        >
          {/* Short on a phone, where it shares the row with the page's title. */}
          <span className="md:hidden">{shortMonthLabel(value)}</span>
          <span className="hidden md:inline">{monthLabel(value)}</span>
        </button>
        <input
          ref={picker}
          type="month"
          aria-label="Elegir mes"
          value={value}
          onChange={(event) => event.target.value && onChange(event.target.value)}
          className="pointer-events-none absolute inset-0 opacity-0"
          tabIndex={-1}
        />
      </div>

      {isCurrent ? null : (
        <button
          type="button"
          onClick={() => onChange(latest)}
          className="min-h-11 flex-none rounded-full bg-brand-tint px-2 text-xs md:min-h-9 md:px-3 font-semibold text-brand"
        >
          Este mes
        </button>
      )}
      <button
        type="button"
        aria-label="Mes siguiente"
        onClick={() => onChange(shiftMonth(value, 1))}
        className="flex h-11 w-11 flex-none items-center justify-center rounded-xl text-xl text-text-muted active:bg-surface-sunken"
      >
        <IconChevronRight />
      </button>
    </div>
  );
}

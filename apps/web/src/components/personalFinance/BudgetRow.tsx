"use client";

import { useEffect, useRef, useState } from "react";

import { formatMoney, groupDigits, parseAmountInput } from "@/lib/money";

import type { FinanceOverview } from "./useFinanceOverview";

export type BudgetLine = FinanceOverview["budgets"][number];

/** The limit being typed. Enter or leaving saves, Escape discards. */
function LimitField({
  line,
  currency,
  onClose,
}: {
  line: BudgetLine;
  currency: string;
  /** `undefined` leaves the limit alone, 0 removes it. */
  onClose: (amount?: number) => void;
}) {
  const [amount, setAmount] = useState(line.limit_minor ?? 0);
  const field = useRef<HTMLInputElement>(null);
  // Closing unmounts the field, which blurs it: without this Enter saves twice
  // and Escape saves what it was meant to discard.
  const closed = useRef(false);

  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);

  function close(next?: number) {
    if (closed.current) return;
    closed.current = true;
    onClose(next === (line.limit_minor ?? 0) ? undefined : next);
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        close(amount);
      }}
    >
      <input
        ref={field}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="Sin límite"
        aria-label={`Límite mensual de ${line.name}`}
        value={amount === 0 ? "" : groupDigits(amount, currency)}
        onChange={(event) => setAmount(parseAmountInput(event.target.value))}
        onBlur={() => close(amount)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          close();
        }}
        className="tabular min-h-[36px] w-32 border px-2.5 text-right text-base md:text-sm"
      />
    </form>
  );
}

export function BudgetRow({
  line,
  currency,
  startEditing = false,
  onLimit,
  onClose,
}: {
  line: BudgetLine;
  currency: string;
  startEditing?: boolean;
  onLimit: (amount: number) => void;
  onClose?: () => void;
}) {
  const [editing, setEditing] = useState(startEditing);
  const limited = line.limit_minor !== null;
  const spent = formatMoney(line.spent_minor, currency);
  const percent = Math.min(line.used_bp ?? 0, 10_000) / 100;

  return (
    <li aria-label={line.name} className="flex min-w-0 flex-col gap-1">
      <div className="flex min-h-[24px] items-center justify-between gap-2 text-[0.8125rem]">
        <span className="min-w-0 truncate font-medium">{line.name}</span>
        {editing ? (
          <LimitField
            line={line}
            currency={currency}
            onClose={(amount) => {
              setEditing(false);
              if (amount !== undefined) onLimit(amount);
              onClose?.();
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            aria-label={
              limited
                ? `Cambiar límite de ${line.name}. ${spent} de ${formatMoney(line.limit_minor!, currency)}`
                : `Poner límite a ${line.name}. ${spent} gastados`
            }
            className="hub-press tabular -mr-1 min-h-[36px] flex-none whitespace-nowrap rounded-lg px-1"
          >
            {spent}{" "}
            {limited ? (
              <span className="text-text-muted">de {formatMoney(line.limit_minor!, currency)}</span>
            ) : (
              <span className="text-brand">· Poner límite</span>
            )}
          </button>
        )}
      </div>
      {limited ? (
        <div
          role="progressbar"
          aria-label={`Usado de ${line.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.floor(percent)}
          className="h-1.5 overflow-hidden rounded-full bg-surface-sunken"
        >
          <div
            className={`h-full rounded-full transition-[width] duration-300 ${
              line.exceeded ? "bg-brand" : "bg-text-muted"
            }`}
            style={{ width: `${percent}%` }}
          />
        </div>
      ) : null}
      {line.exceeded || line.card_spent_minor > 0 ? (
        <p className="tabular flex flex-wrap gap-x-2 text-xs text-text-muted">
          {line.exceeded ? (
            <span className="font-semibold text-brand">
              Superaste por {formatMoney(line.over_minor, currency)}
            </span>
          ) : null}
          {line.card_spent_minor > 0 ? (
            <span>Incluye {formatMoney(line.card_spent_minor, currency)} con tarjeta</span>
          ) : null}
        </p>
      ) : null}
    </li>
  );
}

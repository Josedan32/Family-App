"use client";

import { useEffect, useRef, useState } from "react";

import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { IconAlertCircle, IconAlertTriangle, IconPencil } from "@/components/ui/Icons";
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
        className="tabular min-h-[44px] w-36 border px-2 text-right text-base md:text-sm"
      />
    </form>
  );
}

/** From here to the limit there is still time to stop. */
const NEAR_BP = 9_000;

export function isNear(line: BudgetLine): boolean {
  return !line.exceeded && line.used_bp !== null && line.used_bp >= NEAR_BP;
}

function Standing({ line, currency }: { line: BudgetLine; currency: string }) {
  if (line.limit_minor === null) return <p className="text-text-muted">Sin límite</p>;
  if (line.exceeded) {
    return (
      <p className="flex items-center gap-1 font-semibold text-danger">
        <IconAlertCircle className="flex-none text-base" />
        Superado por {formatMoney(line.over_minor, currency)}
      </p>
    );
  }
  // A limit just typed: how much of it is used is the server's to say.
  if (line.used_bp === null) return <p />;
  const used = `${Math.floor(line.used_bp / 100)}\u00a0%`;
  if (!isNear(line)) return <p className="text-text-muted">{used} usado</p>;
  return (
    <p className="flex items-center gap-1 font-semibold text-warning">
      <IconAlertTriangle className="flex-none text-base" />
      {used} · cerca del límite
    </p>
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
    <li
      aria-label={line.name}
      className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface-sunken p-3"
    >
      <div className="flex items-center gap-3 text-sm">
        <span className="relative flex h-14 w-14 flex-none items-center justify-center">
          <span aria-hidden="true" className="absolute inset-0 rounded-full border-[5px] border-border" />
          {limited ? (
            <span
              role="progressbar"
              aria-label={`Usado de ${line.name}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.floor(percent)}
              className="absolute inset-0"
            >
              <span
                className={`budget-ring absolute inset-0 rounded-full ${
                  line.exceeded ? "bg-danger" : "bg-brand"
                }`}
                style={{ "--used": `${percent}%` } as React.CSSProperties}
              />
            </span>
          ) : null}
          <CategoryIcon name={line.name} className="text-[1.375rem] text-text-muted" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{line.name}</span>
          <span className="tabular block whitespace-nowrap text-lg font-semibold">{spent}</span>
        </span>
      </div>
      <div className="tabular flex min-h-6 flex-wrap items-center justify-between gap-x-2 text-xs">
        <Standing line={line} currency={currency} />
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
            // As tall as a finger needs, without spreading the rows apart.
            className={`hub-press -my-3 ml-auto flex flex-none items-center gap-1 whitespace-nowrap xl:-my-1 ${
              limited ? "text-text-muted" : "font-semibold text-brand"
            }`}
          >
            {limited ? `de ${formatMoney(line.limit_minor!, currency)}` : "Poner límite"}
            {limited ? <IconPencil className="text-sm" /> : null}
          </button>
        )}
      </div>
      {line.card_spent_minor > 0 ? (
        <p className="tabular text-xs text-text-muted">
          Incluye {formatMoney(line.card_spent_minor, currency)} con tarjeta
        </p>
      ) : null}
    </li>
  );
}

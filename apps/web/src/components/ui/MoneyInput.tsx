"use client";

import { useId } from "react";

import { groupDigits, parseAmountInput } from "@/lib/money";

type Kind = "income" | "expense" | "savings" | "debt";

interface Props {
  label: string;
  value: number;
  onChange: (amountMinor: number) => void;
  currency: string;
  required?: boolean;
  /**
   * Colors the field. Income/expense also prefix +/− — savings and debt
   * amounts are never signed, they just carry their module's color.
   */
  kind?: Kind;
  helperText?: string;
  /** Feedback before submit, not only after a failed request. */
  error?: string;
  onBlur?: () => void;
  inputRef?: React.Ref<HTMLInputElement>;
  /** The amount is what the form is about: large, centred, in its colour. */
  hero?: boolean;
}

const SIGN: Partial<Record<Kind, string>> = { income: "+", expense: "−" };
const TONE: Record<Kind, string> = {
  income: "text-income",
  expense: "text-expense",
  savings: "text-savings",
  debt: "text-debt",
};

export function MoneyInput({
  label,
  value,
  onChange,
  currency,
  required,
  kind,
  helperText,
  error,
  onBlur,
  inputRef,
  hero = false,
}: Props) {
  const id = useId();
  const tone = kind ? TONE[kind] : "";
  const sign = kind ? (SIGN[kind] ?? "") : "";
  const errorId = error ? `${id}-error` : undefined;
  const helperId = helperText ? `${id}-helper` : undefined;

  return (
    <div
      data-hero={hero ? kind : undefined}
      className={hero ? "money-hero flex flex-col items-center gap-1 rounded-2xl px-4 py-3" : "flex flex-col gap-1"}
    >
      <label htmlFor={id} className="text-sm font-medium text-text-muted">
        {label}
      </label>
      <div className={`relative flex w-full items-center ${tone}`}>
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute ${hero ? "left-0 text-[1.375rem]" : "left-3 text-lg"}`}
        >
          {sign}${" "}
        </span>
        <input
          id={id}
          ref={inputRef}
          /* Not type="number": its mobile keyboard and validation are both wrong
             for currency, and it allows exponent notation. */
          type="text"
          inputMode="numeric"
          autoComplete="off"
          required={required}
          aria-describedby={errorId ?? helperId}
          aria-invalid={error ? true : undefined}
          value={value === 0 ? "" : groupDigits(value, currency)}
          onChange={(event) => onChange(parseAmountInput(event.target.value))}
          onBlur={onBlur}
          placeholder={hero ? "0" : undefined}
          className={
            hero
              ? `tabular w-full border-0 border-b-2 bg-transparent px-9 py-1 text-center text-[min(2.5rem,10vw)] font-bold ${
                  error ? "border-danger" : "border-transparent focus:border-current"
                }`
              : `tabular w-full rounded-lg border bg-surface py-3 pr-3 text-lg ${
                  error ? "border-danger" : "border-outline"
                } ${kind ? "pl-9" : "pl-7"}`
          }
        />
      </div>
      {error ? (
        <span id={errorId} role="alert" className="text-xs font-medium text-danger">
          {error}
        </span>
      ) : helperText ? (
        <span id={helperId} className="text-xs text-text-muted">
          {helperText}
        </span>
      ) : null}
    </div>
  );
}

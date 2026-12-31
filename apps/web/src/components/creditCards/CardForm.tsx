"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { clientFetch } from "@/lib/api/client";
import type { CreditCard } from "@/lib/creditCards";
import { addDays, formatDayMonth, nextCutoffOn, todayLocal } from "@/lib/dates";
import { pushToast } from "@/lib/toast";

import { Chips } from "./Chips";
import { formatPercent, isDay, isPercent, parsePercent } from "./decimal";

const ON_THE_STATEMENT = "Está en tu extracto";
const BAD_PERCENT = "Ingresa un porcentaje entre 0 y 999,99";
/** February ends before these days. */
const LAST_DAY_OF_EVERY_MONTH = 28;

const METHODS = [
  { value: "installments", label: "Todo lo del mes" },
  { value: "percentage", label: "Un porcentaje" },
] as const;
type Method = (typeof METHODS)[number]["value"];

const NETWORKS = [
  { value: "visa", label: "Visa" },
  { value: "mastercard", label: "Mastercard" },
  { value: "amex", label: "Amex" },
  { value: "", label: "Otra" },
] as const;
type Network = (typeof NETWORKS)[number]["value"];

const EXPIRES = /^(0[1-9]|1[0-2])\/[0-9]{2}$/;

const percentText = (value: number | null | undefined) =>
  value === null || value === undefined ? "" : formatPercent(value);

/** A new card or, with `card`, the terms of one that exists. */
export function CardForm({ card, onDone }: { card?: CreditCard; onDone: () => void }) {
  const queryClient = useQueryClient();
  const currency = card?.currency ?? "COP";
  const [name, setName] = useState(card?.nickname ?? "");
  const [bank, setBank] = useState(card?.bank_label ?? "");
  const [limit, setLimit] = useState(card?.credit_limit_minor ?? 0);
  const [network, setNetwork] = useState<Network>(card?.network ?? "");
  const [lastFour, setLastFour] = useState(card?.last_four ?? "");
  const [expires, setExpires] = useState(card?.expires ?? "");
  const [touched, setTouched] = useState({ name: false, bank: false, limit: false });
  const [cutoff, setCutoff] = useState(card ? String(card.statement_cutoff_day) : "");
  const [days, setDays] = useState(card ? String(card.payment_due_days) : "15");
  const [rate, setRate] = useState(percentText(card?.interest_rate_monthly_pct));
  const [fee, setFee] = useState(card?.management_fee_minor ?? 0);
  const [advanceRate, setAdvanceRate] = useState(percentText(card?.advance_rate_monthly_pct));
  const [method, setMethod] = useState<Method>(
    card?.minimum_method === "percentage" ? "percentage" : "installments",
  );
  const [minPct, setMinPct] = useState(
    card?.minimum_payment_pct ? percentText(card.minimum_payment_pct) : "",
  );
  const [floor, setFloor] = useState(card?.minimum_payment_floor_minor ?? 0);
  const [fromPurchase, setFromPurchase] = useState(card?.interest_from_purchase ?? false);

  const byPercentage = method === "percentage";
  const cutoffValid = isDay(cutoff, 31);
  const daysValid = isDay(days, 90);
  const minPctValid = isPercent(minPct) && parsePercent(minPct) > 0;
  const lastFourValid = lastFour === "" || lastFour.length === 4;
  const expiresValid = expires === "" || EXPIRES.test(expires);
  const termsValid =
    !!name.trim() && !!bank.trim() && limit > 0 && cutoffValid && daysValid && isPercent(rate) &&
    lastFourValid && expiresValid;
  const optionsValid =
    (advanceRate === "" || isPercent(advanceRate)) && (!byPercentage || minPctValid);

  const terms = () => ({
    nickname: name.trim(),
    bank_label: bank.trim(),
    credit_limit_minor: limit,
    network: network || null,
    last_four: lastFour || null,
    expires: expires || null,
    interest_rate_monthly_pct: parsePercent(rate),
    statement_cutoff_day: Number(cutoff),
    payment_due_days: Number(days),
    management_fee_minor: fee > 0 ? fee : null,
    advance_rate_monthly_pct: advanceRate === "" ? null : parsePercent(advanceRate),
    minimum_method: method,
    // Unused by the other method, so an existing card keeps the one it had.
    minimum_payment_pct: byPercentage ? parsePercent(minPct) : (card?.minimum_payment_pct ?? 0),
    minimum_payment_floor_minor: floor > 0 ? floor : null,
    interest_from_purchase: fromPurchase,
  });

  const save = useMutation({
    mutationFn: async () => {
      if (!card) {
        await clientFetch("/me/credit-cards", { method: "POST", body: JSON.stringify(terms()) });
        return;
      }
      // Only what changed: sending the cutoff again would move dates already set.
      const changes = Object.entries(terms()).filter(
        ([field, value]) => card[field as keyof CreditCard] !== value,
      );
      if (!changes.length) return;
      await clientFetch(`/me/credit-cards/${card.id}`, {
        method: "PATCH",
        body: JSON.stringify(Object.fromEntries(changes)),
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["credit-cards"] });
      if (card) await queryClient.invalidateQueries({ queryKey: ["credit-card", card.id] });
      pushToast({ message: card ? "Tarjeta actualizada" : "Tarjeta registrada", type: "success" });
      onDone();
    },
  });

  const next = cutoffValid ? nextCutoffOn(Number(cutoff), todayLocal()) : "";

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        setTouched({ name: true, bank: true, limit: true });
        if (termsValid && optionsValid) save.mutate();
      }}
    >
      <Input
        label="Nombre"
        required
        maxLength={120}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => setTouched({ ...touched, name: true })}
        error={touched.name && !name.trim() ? "Dale un nombre a esta tarjeta" : undefined}
      />
      <Input
        label="Banco"
        required
        maxLength={120}
        value={bank}
        onChange={(e) => setBank(e.target.value)}
        onBlur={() => setTouched({ ...touched, bank: true })}
        error={touched.bank && !bank.trim() ? "Dinos de qué banco es" : undefined}
      />
      <MoneyInput
        label="Cupo"
        value={limit}
        onChange={setLimit}
        onBlur={() => setTouched({ ...touched, limit: true })}
        currency={currency}
        helperText={ON_THE_STATEMENT}
        error={touched.limit && limit <= 0 ? "Ingresa un cupo mayor a cero" : undefined}
        required
      />

      <div className="grid grid-cols-2 gap-3">
        <Input
          label="Día de corte"
          type="number"
          inputMode="numeric"
          min={1}
          max={31}
          required
          value={cutoff}
          onChange={(e) => setCutoff(e.target.value)}
          helperText={ON_THE_STATEMENT}
          error={cutoff !== "" && !cutoffValid ? "Elige un día entre 1 y 31" : undefined}
        />
        <Input
          label="Días para pagar"
          type="number"
          inputMode="numeric"
          min={1}
          max={90}
          required
          value={days}
          onChange={(e) => setDays(e.target.value)}
          helperText={ON_THE_STATEMENT}
          error={days !== "" && !daysValid ? "Elige entre 1 y 90 días" : undefined}
        />
        {cutoffValid && daysValid ? (
          <span className="col-span-2 text-xs text-text-muted">
            Corte el {cutoff} de cada mes; la fecha límite de pago cae {days} días después (el
            próximo extracto: {formatDayMonth(next)} → {formatDayMonth(addDays(next, Number(days)))}
            ).
            {Number(cutoff) > LAST_DAY_OF_EVERY_MONTH
              ? " En los meses más cortos, el último día."
              : ""}
          </span>
        ) : null}
      </div>

      <Input
        label="Interés mensual (%)"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        required
        helperText={ON_THE_STATEMENT}
        value={rate}
        onChange={(e) => setRate(e.target.value)}
        error={rate !== "" && !isPercent(rate) ? BAD_PERCENT : undefined}
      />

      <details className="group rounded-xl border border-border px-3.5">
        <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 font-semibold [&::-webkit-details-marker]:hidden">
          Más opciones
          <span aria-hidden="true" className="text-sm text-brand">
            <span className="group-open:hidden">Ver</span>
            <span className="hidden group-open:inline">Ocultar</span>
          </span>
        </summary>
        <div className="flex flex-col gap-5 pb-4 pt-1">
          <Chips label="Franquicia" options={NETWORKS} value={network} onChange={setNetwork} />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Últimos 4 dígitos"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={lastFour}
              // Never the whole number: only what tells one card from another.
              onChange={(e) => setLastFour(e.target.value.replace(/\D/g, "").slice(0, 4))}
              helperText="Opcional"
              error={lastFourValid ? undefined : "Son cuatro dígitos"}
            />
            <Input
              label="Vence (MM/AA)"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={5}
              placeholder="10/29"
              value={expires}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
                setExpires(digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits);
              }}
              helperText="Opcional"
              error={expires.length === 5 && !expiresValid ? "Revisa el mes" : undefined}
            />
          </div>
          <MoneyInput
            label="Cuota de manejo"
            value={fee}
            onChange={setFee}
            currency={currency}
            helperText="Déjala vacía si tu banco no la cobra"
          />
          <Input
            label="Tasa de avances (%)"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={advanceRate}
            onChange={(e) => setAdvanceRate(e.target.value)}
            helperText="Vacía: la misma del interés mensual"
            error={advanceRate !== "" && !isPercent(advanceRate) ? BAD_PERCENT : undefined}
          />
          <Chips
            label="Cómo cobra tu banco el pago mínimo"
            options={METHODS}
            value={method}
            onChange={setMethod}
          />
          {byPercentage ? (
            <>
              <Input
                label="Porcentaje (%)"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={minPct}
                onChange={(e) => setMinPct(e.target.value)}
                error={minPct !== "" && !minPctValid ? BAD_PERCENT : undefined}
              />
              <MoneyInput
                label="Mínimo desde"
                value={floor}
                onChange={setFloor}
                currency={currency}
              />
            </>
          ) : null}
          <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
            <input
              type="checkbox"
              checked={fromPurchase}
              onChange={(e) => setFromPurchase(e.target.checked)}
              className="h-5 w-5 flex-none accent-brand"
            />
            Cobra interés desde el día de la compra
          </label>
        </div>
      </details>

      {save.isError ? (
        <p role="alert" className="text-sm text-danger">
          {(save.error as Error).message}
        </p>
      ) : null}
      <Button
        type="submit"
        disabled={!termsValid || !optionsValid || save.isPending}
        disabledReason={termsValid && !optionsValid ? "Revisa los datos de Más opciones" : undefined}
      >
        {save.isPending ? "Guardando…" : card ? "Guardar cambios" : "Guardar tarjeta"}
      </Button>
    </form>
  );
}

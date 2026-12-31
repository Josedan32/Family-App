"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { IconPlus } from "@/components/ui/Icons";
import { Input } from "@/components/ui/Input";
import { LoadError } from "@/components/ui/LoadError";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet } from "@/components/ui/Sheet";
import { ApiError } from "@/lib/api/errors";
import { clientFetch } from "@/lib/api/client";
import { formatDayMonthYear, todayLocal } from "@/lib/dates";
import { pushToast } from "@/lib/toast";

import type { Debt } from "./DebtCard";
import { MoneyDisplay } from "./MoneyDisplay";

const PAYMENT_METHODS = ["cash", "nequi", "bancolombia"] as const;
type PaymentMethod = (typeof PAYMENT_METHODS)[number];

const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "Efectivo",
  nequi: "Nequi",
  bancolombia: "Bancolombia",
};

interface Payment {
  id: string;
  amount_minor: number;
  paid_on: string;
  note: string | null;
  payment_method: PaymentMethod;
}

interface DebtDetailData extends Debt {
  payments: Payment[];
}

export function DebtDetail({
  debt,
  onDeleted,
  summary,
}: {
  debt: Debt;
  onDeleted: () => void;
  /** The debt's card, above its figures. */
  summary?: React.ReactNode;
}) {
  const [paying, setPaying] = useState(false);
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState(0);
  const [paidOn, setPaidOn] = useState(todayLocal());
  const [note, setNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const detail = useQuery({
    queryKey: ["debt-detail", debt.id],
    queryFn: () => clientFetch<DebtDetailData>(`/me/debts/${debt.id}`),
  });

  const pay = useMutation({
    mutationFn: () =>
      clientFetch(`/me/debts/${debt.id}/payments`, {
        method: "POST",
        body: JSON.stringify({
          amount_minor: amount,
          paid_on: paidOn,
          note: note || null,
          payment_method: paymentMethod,
        }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["debts"] });
      await queryClient.invalidateQueries({ queryKey: ["debt-detail", debt.id] });
      setAmount(0);
      setNote("");
      setPaymentMethod("cash");
      setPaying(false);
      pushToast({ message: "Abono registrado", type: "success" });
    },
  });

  const remove = useMutation({
    mutationFn: () => clientFetch(`/me/debts/${debt.id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["debts"] });
      pushToast({ message: "Deuda eliminada", type: "info" });
      onDeleted();
    },
    onError: (error) => {
      setDeleteError(
        error instanceof ApiError && error.type === "debt_has_payments"
          ? "No se puede borrar: elimina primero los pagos registrados."
          : (error as Error).message,
      );
      setConfirmingDelete(false);
    },
  });

  const canPay = debt.status !== "paid";

  return (
    // Two columns on a computer, each scrolling by itself: the page does not.
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-2 lg:grid-rows-[minmax(0,1fr)] lg:items-stretch">
      <div className="flex flex-col gap-4 lg:min-h-0 lg:overflow-y-auto">
        {summary ? <div>{summary}</div> : null}
      <div className="hub-card flex flex-col gap-1 p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <span className="text-text-muted">Deuda original</span>
          <MoneyDisplay amountMinor={debt.principal_minor} currency={debt.currency} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <span className="text-text-muted">Saldo pendiente</span>
          <MoneyDisplay amountMinor={debt.outstanding_minor} currency={debt.currency} kind="debt" />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <span className="text-text-muted">Total abonado</span>
          <MoneyDisplay amountMinor={debt.paid_total_minor} currency={debt.currency} />
        </div>
        {debt.annual_interest_rate !== null ? (
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <span className="text-text-muted">Tasa de interés anual</span>
            <span>{debt.annual_interest_rate}%</span>
          </div>
        ) : null}
        {debt.minimum_payment_minor ? (
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <span className="text-text-muted">Pago mínimo mensual</span>
            <MoneyDisplay amountMinor={debt.minimum_payment_minor} currency={debt.currency} />
          </div>
        ) : null}
        {debt.due_day ? (
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <span className="text-text-muted">Día de pago</span>
            <span>{debt.due_day}</span>
          </div>
        ) : null}
      </div>
      </div>

      <div className="flex flex-col gap-3 lg:min-h-0">
        {canPay ? (
          <Button type="button" className="hub-press flex flex-none items-center justify-center gap-2" onClick={() => setPaying(true)}>
            <IconPlus aria-hidden="true" />
            Registrar abono
          </Button>
        ) : null}

        <section aria-labelledby="debt-payments" className="hub-card flex flex-col gap-2 p-4 lg:min-h-0 lg:flex-1">
          <h2 id="debt-payments" className="text-base font-semibold">
            Pagos registrados
          </h2>
          <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        {detail.isLoading ? null : !detail.data ? (
          <LoadError onRetry={() => void detail.refetch()} />
        ) : detail.data.payments.length ? (
          <ul className="flex flex-col divide-y divide-border">
            {detail.data.payments.map((payment) => (
              <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span className="text-text-muted">
                  {formatDayMonthYear(payment.paid_on)} · {PAYMENT_METHOD_LABEL[payment.payment_method]}
                  {payment.note ? ` · ${payment.note}` : ""}
                </span>
                <MoneyDisplay
                  amountMinor={payment.amount_minor}
                  currency={debt.currency}
                  className="font-semibold"
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-text-muted">Todavía no hay pagos.</p>
        )}
          </div>
        </section>

        <div className="flex flex-none flex-col gap-2">
        {deleteError ? (
          <p role="alert" className="text-sm text-danger">
            {deleteError}
          </p>
        ) : null}
        {confirmingDelete ? (
          <div className="flex items-center gap-2">
            <span className="flex-1 text-sm text-text-muted">¿Eliminar esta deuda?</span>
            <Button type="button" variant="secondary" onClick={() => setConfirmingDelete(false)}>
              No
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Sí, eliminar
            </Button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setDeleteError(null);
              setConfirmingDelete(true);
            }}
            className="self-start text-sm font-semibold text-danger"
          >
            Eliminar deuda
          </button>
        )}
        </div>
      </div>

      <Sheet animated open={paying} onClose={() => setPaying(false)} title="Registrar abono">
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            pay.mutate();
          }}
        >
          <MoneyInput label="Monto" value={amount} onChange={setAmount} currency={debt.currency} kind="debt" hero />
          <Input
            label="Fecha"
            type="date"
            required
            value={paidOn}
            onChange={(event) => setPaidOn(event.target.value)}
          />
          <Input label="Nota (opcional)" value={note} onChange={(event) => setNote(event.target.value)} />
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Método de pago
            </span>
            <Segmented
              label="Método de pago"
              options={PAYMENT_METHODS.map((value) => ({
                value,
                label: PAYMENT_METHOD_LABEL[value],
              }))}
              value={paymentMethod}
              onChange={setPaymentMethod}
            />
          </div>
          {pay.isError ? (
            <p role="alert" className="text-sm text-danger">
              {(pay.error as Error).message}
            </p>
          ) : null}
          <Button type="submit" disabled={pay.isPending || amount <= 0} className="sticky bottom-0 z-10">
            {pay.isPending ? "Guardando…" : "Registrar abono"}
          </Button>
        </form>
      </Sheet>
    </div>
  );
}

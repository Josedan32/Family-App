"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { IconPlus } from "@/components/ui/Icons";
import { Input } from "@/components/ui/Input";
import { LoadError } from "@/components/ui/LoadError";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet } from "@/components/ui/Sheet";
import { ApiError } from "@/lib/api/errors";
import { clientFetch } from "@/lib/api/client";
import { AT_ONCE, tellNotSaved, whyNotSaved } from "@/lib/api/notSaved";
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
  const paymentsRef = useRef<HTMLElement>(null);

  const detail = useQuery({
    queryKey: ["debt-detail", debt.id],
    queryFn: () => clientFetch<DebtDetailData>(`/me/debts/${debt.id}`),
  });

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["debts"] });
    await queryClient.invalidateQueries({ queryKey: ["debt-detail", debt.id] });
  }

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
      await refresh();
      setAmount(0);
      setNote("");
      setPaymentMethod("cash");
      setPaying(false);
      pushToast({ message: "Abono registrado", type: "success" });
    },
  });

  const remove = useMutation({
    ...AT_ONCE,
    mutationFn: () =>
      clientFetch(`/me/debts/${debt.id}`, { method: "DELETE" }, { quietOn: ["debt_has_payments"] }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["debts"] });
      pushToast({ message: "Deuda eliminada", type: "info" });
      onDeleted();
    },
  });

  const removePayment = useMutation({
    ...AT_ONCE,
    mutationFn: (id: string) =>
      clientFetch(`/me/debts/${debt.id}/payments/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      // The reason the debt could not be deleted may be gone.
      remove.reset();
      await refresh();
      pushToast({ message: "Abono eliminado", type: "info" });
      // What had the focus went with the payment.
      paymentsRef.current?.focus();
    },
    onError: tellNotSaved,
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

        <section
          ref={paymentsRef}
          aria-labelledby="debt-payments"
          tabIndex={-1}
          className="hub-card flex flex-col gap-2 p-4 outline-none lg:min-h-0 lg:flex-1"
        >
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
                <span className="min-w-32 flex-1 text-text-muted [overflow-wrap:anywhere]">
                  {formatDayMonthYear(payment.paid_on)} · {PAYMENT_METHOD_LABEL[payment.payment_method]}
                  {payment.note ? ` · ${payment.note}` : ""}
                </span>
                <MoneyDisplay
                  amountMinor={payment.amount_minor}
                  currency={debt.currency}
                  className="font-semibold"
                />
                <ConfirmButton
                  label="Eliminar"
                  pendingLabel={removePayment.variables === payment.id ? "Eliminando…" : undefined}
                  question="¿Eliminar este abono? El saldo de la deuda sube."
                  confirmLabel="Sí, eliminar"
                  pending={removePayment.isPending}
                  onConfirm={() => removePayment.mutate(payment.id)}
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
        {remove.isError ? (
          <p role="alert" className="text-sm text-danger">
            {remove.error instanceof ApiError && remove.error.type === "debt_has_payments"
              ? "No se puede borrar: elimina primero los pagos registrados."
              : whyNotSaved(remove.error)}
          </p>
        ) : null}
        <ConfirmButton
          label="Eliminar deuda"
          pendingLabel="Eliminando…"
          question="¿Eliminar esta deuda?"
          confirmLabel="Sí, eliminar"
          pending={remove.isPending}
          onConfirm={() => remove.mutate()}
        />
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

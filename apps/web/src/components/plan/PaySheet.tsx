"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { PaymentForm } from "@/components/creditCards/PaymentForm";
import {
  PAYMENT_METHOD_LABEL,
  PAYMENT_METHODS,
  type PaymentMethod,
} from "@/components/finance/TransactionForm";
import { useModuleOff } from "@/components/layout/ModulesProvider";
import { openGoals, useGoals } from "@/components/personalFinance/useGoals";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { LoadError } from "@/components/ui/LoadError";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Segmented } from "@/components/ui/Segmented";
import { clientFetch } from "@/lib/api/client";
import type { CreditCard } from "@/lib/creditCards";
import { readLastMethod, saveLastMethod } from "@/lib/lastPaymentMethod";
import { formatMoney } from "@/lib/money";

import { Select } from "./Select";
import { refreshMoney, toastWithUndo, type MonthPlan, type PlanLine, type SectionKind } from "./usePlan";

export type Method = PaymentMethod | "card";

/** The cards a purchase can go on. */
export function useOpenCards(enabled = true): CreditCard[] {
  const off = useModuleOff()("cards");
  const cards = useQuery({
    queryKey: ["credit-cards"],
    queryFn: () => clientFetch<CreditCard[]>("/me/credit-cards"),
    enabled: enabled && !off,
  });
  return (cards.data ?? []).filter((card) => card.status !== "cancelled");
}

export function MethodPicker({
  label,
  value,
  onChange,
  cards,
  cardId,
  onCard,
}: {
  label: string;
  value: Method;
  onChange: (method: Method) => void;
  /** Without any, a card is not offered. */
  cards: CreditCard[];
  cardId: string;
  onCard: (id: string) => void;
}) {
  const options: { value: Method; label: string }[] = PAYMENT_METHODS.map((method) => ({
    value: method, label: PAYMENT_METHOD_LABEL[method],
  }));
  if (cards.length > 0) options.push({ value: "card", label: "Tarjeta" });
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium text-text-muted">{label}</span>
      <Segmented label={label} options={options} value={value} onChange={onChange} />
      {value === "card" ? (
        <div className="mt-2 flex flex-col gap-3">
          {cards.length > 1 ? (
            <Select
              label="¿Cuál tarjeta?"
              value={cardId}
              onChange={onCard}
              options={cards.map((card) => [card.id, card.nickname])}
            />
          ) : null}
          <p className="rounded-xl bg-brand-tint px-3.5 py-3 text-sm">
            Se resta aquí, una sola vez. Cuando pagues la tarjeta, Orbit no lo vuelve a restar.
          </p>
        </div>
      ) : null}
    </div>
  );
}

interface Payment {
  amount_minor: number;
  on: string;
  method: Method;
  cardId: string;
  goalId: string;
}

/** What to send, and where it can be taken back. */
function request(line: PlanLine, kind: SectionKind, month: string, pay: Payment) {
  const { amount_minor, on, method } = pay;
  const place = {
    plan_line_id: line.source_id, plan_month: month, subcategory_id: line.subcategory?.id ?? null,
  };
  if (kind === "debt") {
    const path = `/me/debts/${line.source_id}/payments`;
    return { path, body: { amount_minor, paid_on: on, note: null, payment_method: method } };
  }
  if (kind === "save") {
    const path = `/me/savings-goals/${pay.goalId}/entries`;
    return { path, body: { kind: "deposit", amount_minor, occurred_on: on } };
  }
  if (method === "card") {
    return {
      path: `/me/credit-cards/${pay.cardId}/purchases`,
      body: {
        description: line.name, category_id: line.category?.id, amount_minor, purchased_on: on,
        ...place,
      },
    };
  }
  return {
    path: "/me/transactions",
    body: {
      kind: kind === "income" ? "income" : "expense", category_ids: [line.category?.id],
      name: line.name, note: null, amount_minor, occurred_on: on, payment_method: method, ...place,
    },
  };
}

const SUBMIT: Record<SectionKind, string> = {
  income: "Registrar ingreso", bill: "Registrar pago", debt: "Registrar pago",
  save: "Registrar aporte", spend: "Registrar gasto",
};

function PayForm({
  line,
  kind,
  plan,
  onDone,
}: {
  line: PlanLine;
  kind: SectionKind;
  plan: MonthPlan;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const goals = useGoals(kind === "save");
  const cards = useOpenCards(kind === "bill");
  const [amount, setAmount] = useState(line.remaining_minor || line.planned_minor);
  // A month already gone is filled in with its own day.
  const [on, setOn] = useState(
    plan.period < plan.today.slice(0, 7) && line.due_on ? line.due_on : plan.today,
  );
  const [method, setMethod] = useState<Method>(readLastMethod);
  const [chosenCard, setCard] = useState("");
  const [chosenGoal, setGoal] = useState(line.goal?.id ?? "");
  const [checked, setChecked] = useState(false);
  const open = openGoals(goals.data);
  const goalId = chosenGoal || open[0]?.id || "";
  const cardId = chosenCard || cards[0]?.id || "";

  const save = useMutation({
    mutationFn: async () => {
      const { path, body } = request(line, kind, plan.period, {
        amount_minor: amount, on, method, cardId, goalId,
      });
      const saved = await clientFetch<{ id: string }>(path, {
        method: "POST", body: JSON.stringify(body),
      });
      return `${path}/${saved.id}`;
    },
    onSuccess: (path) => {
      if (kind !== "save" && method !== "card") saveLastMethod(method);
      refreshMoney(queryClient);
      toastWithUndo(
        queryClient,
        kind === "income"
          ? "Ingreso registrado"
          : kind === "save"
            ? "Aporte registrado"
            : `${line.name} quedó pagado`,
        path,
      );
      onDone();
    },
  });

  if (kind === "save" && !line.goal) {
    if (goals.isError) return <LoadError onRetry={() => void goals.refetch()} />;
    if (goals.isPending) return <div className="h-40 animate-pulse rounded-xl bg-surface-sunken" />;
    if (open.length === 0) {
      return (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <p className="text-sm text-text-muted">
            Para aportar necesitas una meta que guarde la plata. Crea una y vuelve aquí.
          </p>
          <Link
            href="/finanzas?tab=savings"
            className="flex min-h-11 items-center text-sm font-semibold text-brand"
          >
            Crear una meta
          </Link>
        </div>
      );
    }
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setChecked(true);
        if (amount > 0 && on && !save.isPending) save.mutate();
      }}
    >
      <MoneyInput
        label="Monto"
        value={amount}
        onChange={setAmount}
        currency={plan.currency}
        kind={kind === "income" ? "income" : kind === "save" ? "savings" : "expense"}
        hero
        error={checked && amount <= 0 ? "Ingresa un monto mayor a cero" : undefined}
      />
      {amount !== line.planned_minor && line.real_minor === 0 && kind !== "save" ? (
        <p className="-mt-2 text-center text-sm text-text-muted">
          El plan era {formatMoney(line.planned_minor, plan.currency)}
        </p>
      ) : null}
      {kind === "save" && !line.goal && open.length > 1 ? (
        <Select
          label="Meta"
          value={goalId}
          onChange={setGoal}
          options={open.map((goal) => [goal.id, goal.name])}
        />
      ) : null}
      <Input
        label="Fecha"
        type="date"
        value={on}
        onChange={(event) => setOn(event.target.value)}
        error={checked && !on ? "Elige una fecha" : undefined}
      />
      {kind === "save" ? null : (
        <MethodPicker
          label={kind === "income" ? "Llegó a" : "Pagaste con"}
          value={method === "card" && cards.length === 0 ? "cash" : method}
          onChange={setMethod}
          cards={cards}
          cardId={cardId}
          onCard={setCard}
        />
      )}
      {save.isError ? (
        <p role="alert" className="text-sm text-danger">
          {save.error.message}
        </p>
      ) : null}
      <Button type="submit" disabled={save.isPending}>
        {save.isPending ? "Guardando…" : SUBMIT[kind]}
      </Button>
    </form>
  );
}

/** Records what a line asks for, in the module it belongs to. */
export function PayLine(props: {
  line: PlanLine;
  kind: SectionKind;
  plan: MonthPlan;
  onDone: () => void;
}) {
  const { line, onDone } = props;
  const isCard = line.source === "card";
  const cards = useQuery({
    queryKey: ["credit-cards"],
    queryFn: () => clientFetch<CreditCard[]>("/me/credit-cards"),
    enabled: isCard,
  });
  if (!isCard) return <PayForm {...props} />;
  const card = cards.data?.find(({ id }) => id === line.source_id);
  if (card) return <PaymentForm card={card} onDone={onDone} />;
  if (cards.isError) return <LoadError onRetry={() => void cards.refetch()} />;
  return <div className="h-40 animate-pulse rounded-xl bg-surface-sunken" />;
}

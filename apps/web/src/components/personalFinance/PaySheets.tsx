"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useState } from "react";

import { PaymentForm } from "@/components/creditCards/PaymentForm";
import { GoalEntryForm } from "@/components/finance/GoalEntryForm";
import { LoadError } from "@/components/ui/LoadError";
import { Sheet } from "@/components/ui/Sheet";
import { clientFetch } from "@/lib/api/client";
import type { CreditCard } from "@/lib/creditCards";

import { openGoals, useGoals } from "./useGoals";

/** Which one, when there is more than one; then its form. */
function Chooser<Option extends { id: string }>({
  label,
  options,
  name,
  children,
}: {
  label: string;
  options: Option[];
  name: (option: Option) => string;
  children: (option: Option) => React.ReactNode;
}) {
  const fieldId = useId();
  const [chosen, setChosen] = useState("");
  const option = options.find((o) => o.id === chosen) ?? options[0];
  return (
    <div className="flex flex-col gap-4 pb-2">
      {options.length > 1 ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={fieldId} className="text-sm font-medium text-text-muted">
            {label}
          </label>
          <select
            id={fieldId}
            value={option.id}
            onChange={(event) => setChosen(event.target.value)}
            className="min-h-[52px] border px-3 text-base"
          >
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {name(o)}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <p className="font-semibold">{name(option)}</p>
      )}
      <div key={option.id}>{children(option)}</div>
    </div>
  );
}

function Nothing({ message, href, action }: { message: string; href: string; action: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-8 text-center">
      <p className="text-sm text-text-muted">{message}</p>
      <Link href={href} className="flex min-h-11 items-center text-sm font-semibold text-brand">
        {action}
      </Link>
    </div>
  );
}

const Loading = () => <div className="h-40 animate-pulse rounded-xl bg-surface-sunken" />;

function Savings({ onDone }: { onDone: () => void }) {
  const goals = useGoals();
  if (goals.isPending) return <Loading />;
  if (!goals.data) return <LoadError onRetry={() => void goals.refetch()} />;
  const open = openGoals(goals.data);
  if (open.length === 0) {
    return (
      <Nothing
        message="Aún no tienes una meta a la que abonar."
        href="/finanzas?tab=savings"
        action="Crear una meta"
      />
    );
  }
  return (
    <Chooser label="Meta" options={open} name={(goal) => goal.name}>
      {(goal) => <GoalEntryForm goal={goal} onDone={onDone} />}
    </Chooser>
  );
}

function Cards({ onDone }: { onDone: () => void }) {
  const cards = useQuery({
    queryKey: ["credit-cards"],
    queryFn: () => clientFetch<CreditCard[]>("/me/credit-cards"),
  });
  if (cards.isPending) return <Loading />;
  if (!cards.data) return <LoadError onRetry={() => void cards.refetch()} />;
  const active = cards.data.filter((card) => card.status !== "cancelled");
  if (active.length === 0) {
    return (
      <Nothing
        message="Aún no tienes tarjetas registradas."
        href="/finanzas/tarjetas"
        action="Registrar una tarjeta"
      />
    );
  }
  return (
    <Chooser label="Tarjeta" options={active} name={(card) => card.nickname}>
      {(card) => <PaymentForm card={card} onDone={onDone} />}
    </Chooser>
  );
}

export function PaySheets({
  open,
  onClose,
}: {
  open: "savings" | "card" | null;
  onClose: () => void;
}) {
  return (
    <>
      <Sheet animated side open={open === "savings"} onClose={onClose} title="Abonar ahorro">
        <Savings onDone={onClose} />
      </Sheet>
      <Sheet animated side open={open === "card"} onClose={onClose} title="Pagar tarjeta">
        <Cards onDone={onClose} />
      </Sheet>
    </>
  );
}

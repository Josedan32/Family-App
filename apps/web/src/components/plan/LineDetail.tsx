"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { PAYMENT_METHOD_LABEL } from "@/components/finance/TransactionForm";
import { Button } from "@/components/ui/Button";
import { IconPencil } from "@/components/ui/Icons";
import { clientFetch } from "@/lib/api/client";
import { formatDayMonth } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { pushToast } from "@/lib/toast";

import { Chip } from "./Chip";
import { TONE } from "./PlanList";
import { monthName, standing, verbFor, whenText } from "./planText";
import { linesFor, refreshMoney, type MonthPlan, type PlanLine, type PlanMovement, type SectionKind } from "./usePlan";

const METHOD = { ...PAYMENT_METHOD_LABEL, card: "Tarjeta" };

function details({ occurred_on, payment_method, subcategory }: PlanMovement): string {
  return [
    formatDayMonth(occurred_on), payment_method && METHOD[payment_method], subcategory?.name,
  ].filter(Boolean).join(" · ");
}

/** The lines one movement could be in. Choosing one puts it there. */
function PlaceChips({
  movement,
  plan,
  current,
}: {
  movement: PlanMovement;
  plan: MonthPlan;
  current?: string;
}) {
  const queryClient = useQueryClient();
  const place = useMutation({
    mutationFn: (line: PlanLine) =>
      clientFetch(`/me/hub/plan/movements/${movement.source}/${movement.id}`, {
        method: "PUT",
        body: JSON.stringify({ plan_line_id: line.source_id, period: plan.period }),
      }),
    onSuccess: (_, line) => {
      refreshMoney(queryClient);
      pushToast({ message: `Ahora está en ${line.name}`, type: "success" });
    },
  });
  const lines = linesFor(plan.sections, movement.kind).filter(
    ({ line }) => line.source_id !== current,
  );
  if (lines.length === 0) {
    return <p className="text-sm text-text-muted">Agrega primero una línea a tu plan.</p>;
  }
  return (
    <div role="group" aria-label={`¿Dónde va ${movement.name}?`} className="flex flex-wrap gap-2">
      {lines.map(({ line }) => (
        <Chip key={line.source_id} onClick={() => !place.isPending && place.mutate(line)}>
          {line.name}
        </Chip>
      ))}
    </div>
  );
}

/** Only these two are placed by hand. The rest belong to their own module. */
const canMove = ({ source }: PlanMovement) =>
  source === "transaction" || source === "card_purchase";

function MovementRow({
  movement,
  plan,
  current,
}: {
  movement: PlanMovement;
  plan: MonthPlan;
  current: PlanLine;
}) {
  const [moving, setMoving] = useState(false);
  return (
    <li className="flex flex-col gap-2 border-t border-border py-2 text-sm first:border-0">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block [overflow-wrap:anywhere]">{movement.name}</span>
          <span className="block text-xs text-text-muted">{details(movement)}</span>
        </span>
        <span className="flex flex-none items-center gap-2">
          <span className="tabular">{formatMoney(movement.amount_minor, plan.currency)}</span>
          {canMove(movement) && current.source === "plan" ? (
            <button
              type="button"
              aria-expanded={moving}
              aria-label={`Mover ${movement.name}`}
              onClick={() => setMoving(!moving)}
              className="hub-press min-h-11 px-1 font-semibold text-brand"
            >
              Mover
            </button>
          ) : null}
        </span>
      </div>
      {moving ? <PlaceChips movement={movement} plan={plan} current={current.source_id} /> : null}
    </li>
  );
}

const HOME: Partial<Record<PlanLine["source"], { label: string; href: (id: string) => string }>> = {
  debt: { label: "Deudas", href: (id) => `/finanzas/deudas/${id}` },
  card: { label: "Tarjetas", href: (id) => `/finanzas/tarjetas/${id}` },
  goal: { label: "Ahorros", href: (id) => `/finanzas/ahorros/${id}` },
};

export function LineDetail({
  line,
  kind,
  plan,
  onEdit,
  onPay,
}: {
  line: PlanLine;
  kind: SectionKind;
  plan: MonthPlan;
  onEdit: () => void;
  onPay: () => void;
}) {
  const state = standing(kind, line, { ...plan, month: plan.period });
  const verb = verbFor(kind, line);
  const home = HOME[line.source];
  const figures = [
    [`Plan de ${monthName(plan.period)}`, formatMoney(line.planned_minor, plan.currency)],
    ["Real", line.is_reserved ? "Aparte" : formatMoney(line.real_minor, plan.currency)],
  ];
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3">
        {figures.map(([label, figure]) => (
          <div key={label} className="hub-card min-w-0 p-4">
            <dt className="text-xs text-text-muted">{label}</dt>
            <dd className="tabular text-lg font-bold [overflow-wrap:anywhere]">{figure}</dd>
          </div>
        ))}
      </dl>
      <p className={`text-sm ${TONE[state.tone]}`}>{state.text}</p>
      {home ? (
        <p className="rounded-xl bg-brand-tint px-3.5 py-3 text-sm">
          Viene de {home.label}. El monto y la fecha se cambian allá, y aquí se actualizan solos.
        </p>
      ) : (
        <p className="text-sm text-text-muted">
          {whenText(line)}
          {line.category ? (
            <span className="block">
              Categoría: {line.category.name}
              {line.subcategory ? `, ${line.subcategory.name}` : ""}
            </span>
          ) : null}
        </p>
      )}
      <section aria-label="Movimientos" className="hub-card p-4">
        <h3 className="mb-1 text-base font-semibold">Movimientos</h3>
        {line.movements.length > 0 ? (
          <ul>
            {line.movements.map((movement) => (
              <MovementRow
                key={`${movement.source}:${movement.id}`}
                movement={movement}
                plan={plan}
                current={line}
              />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-text-muted">Ninguno este mes.</p>
        )}
      </section>
      <div className="flex gap-2 *:flex-1">
        {home ? (
          <Link
            href={home.href(line.source_id)}
            className="hub-press flex min-h-[48px] items-center justify-center rounded-lg border border-border bg-surface px-4 font-medium"
          >
            Abrir {home.label}
          </Link>
        ) : (
          <Button type="button" variant="secondary" onClick={onEdit}>
            <span className="flex items-center justify-center gap-2">
              <IconPencil />
              Editar
            </span>
          </Button>
        )}
        {verb ? (
          <Button type="button" onClick={onPay}>
            {verb}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function Unplanned({ plan }: { plan: MonthPlan }) {
  if (plan.unplanned.length === 0) {
    return <p className="text-sm text-success">Todo quedó ubicado.</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-muted">
        Movimientos que no cayeron en ninguna línea. Dile a cada uno de dónde salió.
      </p>
      {plan.unplanned.map((movement) => (
        <section
          key={`${movement.source}:${movement.id}`}
          aria-label={movement.name}
          className="hub-card flex flex-col gap-3 p-4"
        >
          <div className="flex justify-between gap-3">
            <span className="min-w-0">
              <b className="block [overflow-wrap:anywhere]">{movement.name}</b>
              <span className="block text-xs text-text-muted">
                {[details(movement), movement.category?.name].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className="tabular flex-none">
              {formatMoney(movement.amount_minor, plan.currency)}
            </span>
          </div>
          <PlaceChips movement={movement} plan={plan} />
        </section>
      ))}
    </div>
  );
}

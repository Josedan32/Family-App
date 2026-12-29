"use client";

import Link from "next/link";
import { useState } from "react";

import { MoneyDisplay } from "@/components/finance/MoneyDisplay";
import { transactionTitle, type Transaction } from "@/components/finance/TransactionRow";
import { derivedSource } from "@/components/finance/transactionSource";
import { Segmented } from "@/components/ui/Segmented";
import { formatDayMonth } from "@/lib/dates";

import { MovementSheet } from "./MovementSheet";
import { Panel } from "./Panel";
import { isUnsaved, MOVEMENTS_LIMIT, useMovements } from "./useMovements";

const KINDS = [
  { value: "all", label: "Todos" },
  { value: "expense", label: "Gastos" },
  { value: "income", label: "Ingresos" },
] as const;
type KindFilter = (typeof KINDS)[number]["value"];

function MovementRow({ movement, onOpen }: { movement: Transaction; onOpen: () => void }) {
  const title = transactionTitle(movement);
  const derived = derivedSource(movement.source);
  const details = [
    formatDayMonth(movement.occurred_on),
    ...(movement.name ? movement.categories.map((c) => c.name) : []),
    ...(derived ? [derived.pill] : []),
  ];
  return (
    <li>
      <button
        type="button"
        disabled={isUnsaved(movement)}
        onClick={onOpen}
        className="hub-row hub-press flex min-h-[52px] w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left disabled:opacity-60"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{title}</span>
          <span className="block truncate text-xs text-text-muted">{details.join(" · ")}</span>
        </span>
        <MoneyDisplay
          amountMinor={movement.amount_minor}
          currency={movement.currency}
          kind={movement.kind}
          className="flex-none whitespace-nowrap text-sm font-semibold"
        />
      </button>
    </li>
  );
}

export function MovementsPanel({
  month,
  onAdd,
  className = "",
}: {
  month: string;
  /** Takes the member to wherever a movement is recorded. */
  onAdd?: () => void;
  className?: string;
}) {
  const query = useMovements(month);
  const [kind, setKind] = useState<KindFilter>("all");
  const [chosenCategory, setChosenCategory] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const items = query.data?.items ?? [];
  const ofKind = items.filter((m) => kind === "all" || m.kind === kind);
  const categories = [
    ...new Map(ofKind.flatMap((m) => m.categories).map((c) => [c.id, c.name])),
  ].sort(([, a], [, b]) => a.localeCompare(b, "es"));
  // Another month or kind may not have the chosen category: then it is no filter.
  const category = categories.some(([id]) => id === chosenCategory) ? chosenCategory : "";
  const visible = ofKind.filter(
    (m) => !category || m.categories.some((c) => c.id === category),
  );

  return (
    <>
      <Panel
        title="Movimientos"
        loading={query.isPending}
        error={query.isError && !query.data}
        onRetry={() => void query.refetch()}
        minHeight="18rem"
        className={className}
        action={
          items.length >= MOVEMENTS_LIMIT ? (
            <Link
              href={`/finanzas?tab=expense&mes=${month}`}
              className="hub-press flex min-h-[36px] items-center text-[0.8125rem] font-semibold text-brand"
            >
              Ver todos
            </Link>
          ) : null
        }
      >
        {items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
            <p className="text-sm text-text-muted">Aún no hay movimientos este mes.</p>
            <button
              type="button"
              onClick={onAdd}
              className="hub-press min-h-[44px] rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand"
            >
              Registrar el primero
            </button>
          </div>
        ) : (
          <>
            <Segmented label="Tipo" options={KINDS} value={kind} onChange={setKind} />
            <select
              aria-label="Filtrar por categoría"
              value={category}
              onChange={(event) => setChosenCategory(event.target.value)}
              className="min-h-[44px] flex-none border px-3 text-base md:text-sm"
            >
              <option value="">Todas las categorías</option>
              {categories.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            {visible.length === 0 ? (
              <p className="py-8 text-center text-sm text-text-muted">Nada con este filtro.</p>
            ) : (
              <ul
                key={`${kind}-${category}`}
                aria-label="Movimientos"
                className="hub-enter-fast -mx-2 min-h-0 flex-1 overflow-y-auto overscroll-contain"
              >
                {visible.map((movement) => (
                  <MovementRow
                    key={movement.id}
                    movement={movement}
                    onOpen={() => setOpenId(movement.id)}
                  />
                ))}
              </ul>
            )}
          </>
        )}
      </Panel>
      <MovementSheet id={openId} onClose={() => setOpenId(null)} />
    </>
  );
}

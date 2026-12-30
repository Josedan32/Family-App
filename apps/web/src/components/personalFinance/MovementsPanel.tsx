"use client";

import { useState } from "react";

import { MoneyDisplay } from "@/components/finance/MoneyDisplay";
import { methodLabel, TransactionsTable } from "@/components/finance/tables";
import { transactionTitle, type Transaction } from "@/components/finance/TransactionRow";
import { derivedSource } from "@/components/finance/transactionSource";
import { Button } from "@/components/ui/Button";
import {
  ActiveFilters,
  FilterButton,
  FilterChip,
  FilterSection,
  SearchField,
} from "@/components/ui/filters";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet } from "@/components/ui/Sheet";
import { formatDayMonth } from "@/lib/dates";
import {
  filterTransactions,
  hiddenFilterCount,
  NO_TRANSACTION_FILTERS,
  type TransactionFilters,
} from "@/lib/financeFilters";
import { useViewMode } from "@/lib/viewMode";

import { MovementSheet } from "./MovementSheet";
import { Panel } from "./Panel";
import { isUnsaved, useMovements } from "./useMovements";

const KINDS = [
  { value: "all", label: "Todos" },
  { value: "expense", label: "Gastos" },
  { value: "income", label: "Ingresos" },
] as const;
type KindFilter = (typeof KINDS)[number]["value"];

const NONE_OF_KIND: Record<KindFilter, string> = {
  all: "No hay movimientos este mes.",
  expense: "No hay gastos este mes.",
  income: "No hay ingresos este mes.",
};

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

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
  const asTable = useViewMode() === "table";
  const [kind, setKind] = useState<KindFilter>("all");
  const [chosen, setChosen] = useState<TransactionFilters>(NO_TRANSACTION_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const items = query.data?.items ?? [];
  const ofKind = items.filter((m) => kind === "all" || m.kind === kind);
  const categories = [
    ...new Map(ofKind.flatMap((m) => m.categories).map((c) => [c.id, c.name])),
  ].sort(([, a], [, b]) => a.localeCompare(b, "es"));
  const methods = [...new Set(ofKind.map((m) => m.payment_method))];
  // Another month or kind may not have what was chosen: then it is no filter.
  const filters: TransactionFilters = {
    query: chosen.query,
    categoryIds: chosen.categoryIds.filter((id) => categories.some(([known]) => known === id)),
    methods: chosen.methods.filter((method) => methods.includes(method)),
  };
  const visible = filterTransactions(ofKind, filters);
  const hidden = hiddenFilterCount(filters);
  const filtering = filters.query.trim() !== "" || hidden > 0;

  const clear = () => setChosen(NO_TRANSACTION_FILTERS);
  const toggleCategory = (id: string) =>
    setChosen({ ...chosen, categoryIds: toggle(chosen.categoryIds, id) });
  const toggleMethod = (method: string) =>
    setChosen({ ...chosen, methods: toggle(chosen.methods, method) });
  const activeFilters = [
    ...categories
      .filter(([id]) => filters.categoryIds.includes(id))
      .map(([id, label]) => ({ key: `c-${id}`, label, onRemove: () => toggleCategory(id) })),
    ...filters.methods.map((method) => ({
      key: `m-${method}`,
      label: methodLabel(method),
      onRemove: () => toggleMethod(method),
    })),
  ];
  // Replays the entrance when the list changes for another, not at every letter.
  const listKey = [kind, ...filters.categoryIds, ...filters.methods].join();
  const scroller = "hub-enter-fast min-h-0 flex-1 overflow-y-auto overscroll-contain";

  return (
    <>
      <Panel
        title="Movimientos"
        loading={query.isPending}
        error={query.isError && !query.data}
        onRetry={() => void query.refetch()}
        minHeight="18rem"
        className={className}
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
            <div className="flex flex-none items-center gap-2">
              <SearchField
                value={chosen.query}
                onChange={(text) => setChosen({ ...chosen, query: text })}
                placeholder="Buscar"
              />
              <FilterButton count={hidden} onClick={() => setFiltersOpen(true)} />
            </div>
            <ActiveFilters items={activeFilters} onClear={clear} />
            {filtering ? (
              <p className="text-xs text-text-muted" aria-live="polite">
                {visible.length} de {ofKind.length} movimientos
              </p>
            ) : null}
            {visible.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-8 text-center">
                <p className="text-sm text-text-muted">
                  {filtering ? "Nada con estos filtros." : NONE_OF_KIND[kind]}
                </p>
                {filtering ? (
                  <button
                    type="button"
                    onClick={clear}
                    className="hub-press min-h-[44px] rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand"
                  >
                    Limpiar filtros
                  </button>
                ) : null}
              </div>
            ) : asTable ? (
              <div key={listKey} className={scroller}>
                <TransactionsTable
                  kind={kind}
                  transactions={visible}
                  rowAction={(m) => (isUnsaved(m) ? undefined : () => setOpenId(m.id))}
                />
              </div>
            ) : (
              <ul key={listKey} aria-label="Movimientos" className={`-mx-2 ${scroller}`}>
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
      <Sheet animated open={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filtros">
        <div className="flex flex-col gap-6 pb-2">
          <FilterSection title="Categoría">
            {categories.map(([id, name]) => (
              <FilterChip
                key={id}
                selected={filters.categoryIds.includes(id)}
                onClick={() => toggleCategory(id)}
              >
                {name}
              </FilterChip>
            ))}
          </FilterSection>
          <FilterSection title="Método de pago">
            {methods.map((method) => (
              <FilterChip
                key={method}
                selected={filters.methods.includes(method)}
                onClick={() => toggleMethod(method)}
              >
                {methodLabel(method)}
              </FilterChip>
            ))}
          </FilterSection>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="secondary"
              onClick={() => setChosen({ ...chosen, categoryIds: [], methods: [] })}
            >
              Limpiar
            </Button>
            <Button onClick={() => setFiltersOpen(false)}>
              Ver {visible.length} {visible.length === 1 ? "resultado" : "resultados"}
            </Button>
          </div>
        </div>
      </Sheet>
      <MovementSheet id={openId} onClose={() => setOpenId(null)} />
    </>
  );
}

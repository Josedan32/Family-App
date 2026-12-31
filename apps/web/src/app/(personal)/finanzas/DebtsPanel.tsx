"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { DebtCard, type Debt } from "@/components/finance/DebtCard";
import { DebtsTable } from "@/components/finance/tables";
import { useModuleOff } from "@/components/layout/ModulesProvider";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import {
  ActiveFilters,
  ChipChoice,
  FilterButton,
  FilterChip,
  FilterSection,
} from "@/components/ui/filters";
import {
  IconChevronRight,
  IconHandCoins,
  IconHandshake,
} from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { Sheet } from "@/components/ui/Sheet";
import { clientFetch } from "@/lib/api/client";
import {
  NO_DEBT_FILTERS,
  debtCreditors,
  debtStatusCounts,
  filterDebts,
  type DebtFilters,
  type DebtSort,
} from "@/lib/financeFilters";
import { useViewMode } from "@/lib/viewMode";

const SORT_LABEL: Record<DebtSort, string> = {
  due: "Próximo pago",
  outstanding: "Mayor saldo",
  name: "Nombre",
};

/** What is owed to the member, on a page of its own. The cards have their section. */
function OtherDebts() {
  const off = useModuleOff();
  if (off("loans")) return null;
  return (
    <Link href="/finanzas/prestamos" className="block">
      <Card className="flex min-h-11 items-center gap-2 active:bg-surface-sunken">
        <IconHandshake className="flex-none text-[1.375rem] text-debt" />
        <p className="min-w-0 flex-1 font-semibold">Préstamos</p>
        <span aria-hidden="true" className="text-text-muted">
          <IconChevronRight />
        </span>
      </Card>
    </Link>
  );
}

export function DebtsPanel({ onCreate }: { onCreate: () => void }) {
  const asTable = useViewMode() === "table";
  const [filters, setFilters] = useState<DebtFilters>(NO_DEBT_FILTERS);
  const [sheetOpen, setSheetOpen] = useState(false);
  const debts = useQuery({
    queryKey: ["debts"],
    queryFn: () => clientFetch<Debt[]>("/me/debts"),
  });

  if (debts.isLoading) {
    return <div className="h-40 animate-pulse rounded-[20px] bg-surface-sunken" />;
  }

  if (!debts.data) {
    return (
      <div className="flex flex-col gap-4">
        <OtherDebts />
        <LoadError onRetry={() => void debts.refetch()} />
      </div>
    );
  }

  const all = debts.data;
  if (!all.length) {
    return (
      <div className="flex flex-col gap-4">
        <OtherDebts />
        <EmptyState
          icon={<IconHandCoins />}
          message="Registra lo que debes para llevar el saldo pendiente."
          action={<Button onClick={onCreate}>Registrar una deuda</Button>}
        />
      </div>
    );
  }

  const counts = debtStatusCounts(all);
  const creditors = debtCreditors(all);
  const visible = filterDebts(all, filters);
  const toggleCreditor = (creditor: string) =>
    setFilters({
      ...filters,
      creditors: filters.creditors.includes(creditor)
        ? filters.creditors.filter((c) => c !== creditor)
        : [...filters.creditors, creditor],
    });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center">
        <div className="xl:order-last xl:w-48 xl:flex-none">
          <OtherDebts />
        </div>

        <div className="min-w-0 xl:flex-1">
          <ChipChoice
            label="Estado de la deuda"
            value={filters.status}
            onChange={(status) => setFilters({ ...filters, status })}
            options={[
              { value: "all", label: "Todas", count: counts.all },
              { value: "active", label: "Activas", count: counts.active },
              { value: "overdue", label: "En mora", count: counts.overdue },
              { value: "paid", label: "Pagadas", count: counts.paid },
            ]}
          />
        </div>

        <div className="flex items-center gap-2 xl:flex-none">
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-border bg-surface px-3 text-sm">
            <span className="whitespace-nowrap text-text-muted">Ordenar por</span>
            <select
              value={filters.sort}
              onChange={(event) => setFilters({ ...filters, sort: event.target.value as DebtSort })}
              className="field-bare min-h-11 min-w-0 flex-1 bg-transparent font-semibold outline-none"
            >
              {Object.entries(SORT_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {creditors.length > 1 ? (
            <FilterButton count={filters.creditors.length} onClick={() => setSheetOpen(true)} />
          ) : null}
        </div>
      </div>

      <ActiveFilters
        items={filters.creditors.map((creditor) => ({
          key: creditor,
          label: creditor,
          onRemove: () => toggleCreditor(creditor),
        }))}
        onClear={() => setFilters({ ...filters, creditors: [] })}
      />

      {!visible.length ? (
        <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-text-muted">
          {filters.status === "overdue" && !filters.creditors.length
            ? "Ninguna deuda en mora. Vas al día."
            : "Ninguna deuda coincide con los filtros."}
        </p>
      ) : asTable ? (
        <DebtsTable debts={visible} />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((debt) => (
            <Link key={debt.id} href={`/finanzas/deudas/${debt.id}`} className="block">
              <DebtCard debt={debt} />
            </Link>
          ))}
        </div>
      )}

      <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="Filtros">
        <div className="flex flex-col gap-6 pb-2">
          <FilterSection title="Acreedor">
            {creditors.map((creditor) => (
              <FilterChip
                key={creditor}
                selected={filters.creditors.includes(creditor)}
                onClick={() => toggleCreditor(creditor)}
              >
                {creditor}
              </FilterChip>
            ))}
          </FilterSection>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setFilters({ ...filters, creditors: [] })}>
              Limpiar
            </Button>
            <Button onClick={() => setSheetOpen(false)}>
              Ver {visible.length} {visible.length === 1 ? "deuda" : "deudas"}
            </Button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}

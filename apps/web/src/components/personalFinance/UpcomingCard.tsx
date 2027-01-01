"use client";

import Link from "next/link";
import { useState } from "react";

import { MovementIcon } from "@/components/finance/MovementIcon";
import { useModuleOff } from "@/components/layout/ModulesProvider";
import { IconCreditCard, IconHandCoins } from "@/components/ui/Icons";
import { daysBetween, formatDayMonth, todayLocal } from "@/lib/dates";
import { formatMoney } from "@/lib/money";

import { Panel } from "./Panel";
import { RecurringSheet } from "./RecurringSheet";
import { useUpcoming, type UpcomingItem } from "./useUpcoming";

/** How many before "Ver los N". */
const FIRST = 4;

function when(dueOn: string, today: string): string {
  const days = daysBetween(today, dueOn);
  if (days === 0) return "Hoy";
  if (days === 1) return "Mañana";
  if (days > 1) return `En ${days} días · ${formatDayMonth(dueOn)}`;
  return days === -1 ? "Venció ayer" : `Venció hace ${-days} días`;
}

const OWN_PAGE = { debt: "/finanzas/deudas", card: "/finanzas/tarjetas" } as const;
/** Where each one opens. With its module off there is nowhere to go, so it is left out. */
const MODULE = { debt: "debts", card: "cards", recurring: "finances" } as const;
const FALLBACK = { debt: IconHandCoins, card: IconCreditCard, recurring: undefined };

function Row({ item, today, onOpen }: { item: UpcomingItem; today: string; onOpen: () => void }) {
  const className =
    "hub-row hub-press flex min-h-[52px] w-full items-center gap-3 rounded-xl px-2 py-1 text-left";
  const content = (
    <>
      <MovementIcon
        description={item.name}
        category={item.category?.name ?? ""}
        categoryId={item.category?.id}
        Fallback={FALLBACK[item.kind]}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{item.name}</span>
        <span
          className={`block truncate text-xs ${item.overdue ? "font-semibold text-danger" : "text-text-muted"}`}
        >
          {when(item.due_on, today)}
        </span>
      </span>
      <span className="tabular flex-none whitespace-nowrap text-sm font-semibold">
        {item.amount_minor === null ? "—" : formatMoney(item.amount_minor, item.currency)}
      </span>
    </>
  );
  return (
    <li>
      {item.kind === "recurring" ? (
        <button type="button" onClick={onOpen} className={className}>
          {content}
        </button>
      ) : (
        <Link href={`${OWN_PAGE[item.kind]}/${item.source_id}`} className={className}>
          {content}
        </Link>
      )}
    </li>
  );
}

/** Debts, cards and subscriptions, by the date they are due. */
export function UpcomingCard() {
  const upcoming = useUpcoming();
  const [expanded, setExpanded] = useState(false);
  const [managing, setManaging] = useState(false);
  const off = useModuleOff();
  const items = (upcoming.data?.items ?? []).filter(({ kind }) => !off(MODULE[kind]));
  const today = todayLocal();

  return (
    <>
      <Panel
        tour="finances.upcoming"
        title="Próximos pagos"
        loading={upcoming.isPending}
        error={upcoming.isError && !upcoming.data}
        onRetry={() => void upcoming.refetch()}
        minHeight="13rem"
      >
        {items.length === 0 ? (
          <p className="flex flex-1 items-center justify-center text-center text-sm text-text-muted">
            Nada por pagar en los próximos 30 días. Las cuotas, las tarjetas y lo que marques como
            «Se repite» aparecen aquí.
          </p>
        ) : (
          <ul aria-label="Próximos pagos" className="-mx-2">
            {(expanded ? items : items.slice(0, FIRST)).map((item) => (
              <Row
                key={`${item.kind}-${item.source_id}`}
                item={item}
                today={today}
                onOpen={() => setManaging(true)}
              />
            ))}
          </ul>
        )}
        {items.length > FIRST ? (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((all) => !all)}
            className="hub-press -my-2 min-h-[44px] text-sm font-semibold text-brand"
          >
            {expanded ? "Ver menos" : `Ver los ${items.length}`}
          </button>
        ) : null}
      </Panel>
      <RecurringSheet open={managing} onClose={() => setManaging(false)} />
    </>
  );
}

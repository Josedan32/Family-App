"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { BankFiguresForm } from "@/components/creditCards/BankFiguresForm";
import { CardDeck } from "@/components/creditCards/CardDeck";
import { CardForm } from "@/components/creditCards/CardForm";
import { CardsTable } from "@/components/creditCards/CardsTable";
import { CreditPanel } from "@/components/creditCards/CreditPanel";
import { InstallmentsPanel } from "@/components/creditCards/InstallmentsPanel";
import { NextStatementPanel } from "@/components/creditCards/NextStatementPanel";
import { PaymentForm } from "@/components/creditCards/PaymentForm";
import { PaymentPanel } from "@/components/creditCards/PaymentPanel";
import { PurchaseForm } from "@/components/creditCards/PurchaseForm";
import { formatPercent } from "@/components/creditCards/decimal";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconChevronRight, IconCreditCard, IconListChecks, IconPlus } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { Sheet } from "@/components/ui/Sheet";
import { clientFetch } from "@/lib/api/client";
import { byNearestDue, type CreditCard } from "@/lib/creditCards";
import { todayLocal } from "@/lib/dates";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { setViewMode, useViewMode } from "@/lib/viewMode";

type OpenSheet = {
  kind: "new" | "purchase" | "opening" | "payment" | "compare";
  cardId?: string;
};

export function CardsPanel({ holder }: { holder?: string }) {
  const today = todayLocal();
  const onComputer = useMediaQuery("(min-width: 1024px)", false);
  const prefersTable = useViewMode() === "table";
  const asTable = onComputer && prefersTable;
  const [selectedId, setSelectedId] = useState("");
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const query = useQuery({
    queryKey: ["credit-cards"],
    queryFn: () => clientFetch<CreditCard[]>("/me/credit-cards"),
  });

  const cards = byNearestDue(query.data ?? []);
  const selected = cards.find((card) => card.id === selectedId) ?? cards[0];
  const sheetCard = cards.find((card) => card.id === sheet?.cardId);
  const closeSheet = () => setSheet(null);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-11 items-center gap-2">
        <h1 className="flex-1 text-[1.75rem] font-bold tracking-tight">Tarjetas de crédito</h1>
        {selected ? (
          <>
            {onComputer ? (
              <button
                type="button"
                aria-label="Ver como tabla"
                aria-pressed={asTable}
                onClick={() => setViewMode(asTable ? "cards" : "table")}
                className={`hub-press flex h-11 w-11 items-center justify-center rounded-full border border-border text-lg ${
                  asTable ? "bg-brand-tint text-brand" : "bg-surface text-text-muted"
                }`}
              >
                <IconListChecks />
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Nueva tarjeta"
              data-tour="cards.add"
              onClick={() => setSheet({ kind: "new" })}
              className="hub-press flex h-11 w-11 flex-none items-center justify-center rounded-full bg-brand-tint text-lg text-brand"
            >
              <IconPlus />
            </button>
          </>
        ) : null}
      </div>

      {query.isLoading ? (
        <div className="h-64 animate-pulse rounded-2xl bg-surface-sunken" />
      ) : !query.data ? (
        <LoadError onRetry={() => void query.refetch()} />
      ) : !selected ? (
        <EmptyState
          icon={<IconCreditCard />}
          message="Aún no tienes tarjetas"
          action={
            <>
              <p className="max-w-[17rem] text-sm text-text-muted">
                Regístrala con los datos de tu extracto y verás cuánto pagar y hasta cuándo.
              </p>
              <Button data-tour="cards.add" onClick={() => setSheet({ kind: "new" })}>
                Registra tu primera tarjeta
              </Button>
            </>
          }
        />
      ) : asTable ? (
        <CardsTable cards={cards} today={today} />
      ) : (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
            <CardDeck
              cards={cards}
              selectedId={selected.id}
              onSelect={setSelectedId}
              holder={holder}
              onAdd={() => setSheet({ kind: "new" })}
            />
            <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-col">
            <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{selected.nickname}</h2>
            <p className="text-sm text-text-muted">
              Corte el {selected.statement_cutoff_day} · Interés{" "}
              {formatPercent(selected.interest_rate_monthly_pct)} % mensual
            </p>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 xl:grid-cols-2 xl:grid-rows-[auto_auto_1fr]">
            <div data-tour="cards.payment" className="min-w-0">
              <PaymentPanel
                card={selected}
                today={today}
                onPay={() => setSheet({ kind: "payment", cardId: selected.id })}
                onBuy={() => setSheet({ kind: "purchase", cardId: selected.id })}
                onOpening={() => setSheet({ kind: "opening", cardId: selected.id })}
                onCompare={() => setSheet({ kind: "compare", cardId: selected.id })}
              />
            </div>
            <CreditPanel card={selected} />
            <NextStatementPanel card={selected} />
            <div className="min-w-0 xl:col-start-2 xl:row-span-3 xl:row-start-1">
              <InstallmentsPanel cardId={selected.id} />
            </div>
          </div>
          <Link
            href={`/finanzas/tarjetas/${selected.id}`}
            className="flex min-h-11 items-center justify-center gap-1 text-sm font-semibold text-brand"
          >
            Ver movimientos y extractos
              <IconChevronRight />
          </Link>
            </div>
          </div>
        </>
      )}

      <Sheet open={sheet?.kind === "new"} onClose={closeSheet} title="Nueva tarjeta de crédito">
        <CardForm onDone={closeSheet} />
      </Sheet>
      {sheetCard && (sheet?.kind === "purchase" || sheet?.kind === "opening") ? (
        <Sheet open onClose={closeSheet} title="Agregar a la tarjeta">
          <PurchaseForm card={sheetCard} initialKind={sheet.kind} onDone={closeSheet} />
        </Sheet>
      ) : null}
      {sheetCard && sheet?.kind === "payment" ? (
        <Sheet open onClose={closeSheet} title="Registrar pago">
          <PaymentForm card={sheetCard} onDone={closeSheet} />
        </Sheet>
      ) : null}
      {sheetCard?.latest_statement && sheet?.kind === "compare" ? (
        <Sheet open onClose={closeSheet} title="Comparar con tu extracto">
          <BankFiguresForm
            card={sheetCard}
            statement={sheetCard.latest_statement}
            onDone={closeSheet}
          />
        </Sheet>
      ) : null}
    </div>
  );
}

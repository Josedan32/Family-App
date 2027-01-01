"use client";

import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";

import { StatementDetail, StatementTrend } from "@/components/creditCards/StatementCharts";
import { StatementListItem } from "@/components/creditCards/StatementListItem";
import { Button } from "@/components/ui/Button";
import { clientFetch } from "@/lib/api/client";
import {
  newestFirst,
  type CreditCardDetail,
  type CreditCardStatementDetail,
} from "@/lib/creditCards";
import { todayLocal } from "@/lib/dates";

interface StatementProps {
  statement: CreditCardStatementDetail;
  currency: string;
  today: string;
}

/** An earlier statement, with its detail folded away. */
function EarlierStatement({ statement, currency, today }: StatementProps) {
  const detailId = useId();
  const [open, setOpen] = useState(false);
  return (
    <StatementListItem
      statement={statement}
      currency={currency}
      today={today}
      className="hub-card"
    >
      {statement.breakdown ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? detailId : undefined}
          onClick={() => setOpen((shown) => !shown)}
          className="hub-press min-h-11 self-start text-sm font-semibold text-brand"
        >
          {open ? "Ocultar en qué se fue" : "Ver en qué se fue"}
        </button>
      ) : null}
      {open || !statement.breakdown ? (
        <div id={detailId}>
          <StatementDetail breakdown={statement.breakdown} currency={currency} />
        </div>
      ) : null}
    </StatementListItem>
  );
}

function Statements({ card, today }: { card: CreditCardDetail; today: string }) {
  const statements = newestFirst(card.statements);
  const [latest, ...earlier] = statements;
  if (!latest) {
    return <p className="text-sm text-text-muted">Aún no hay extractos cerrados.</p>;
  }
  return (
    <div className="@container flex flex-col gap-4">
      <div className="grid grid-cols-1 items-start gap-4 @3xl:grid-cols-2">
        <StatementTrend newestFirst={statements} currency={card.currency} />
        <StatementListItem
          statement={latest}
          currency={card.currency}
          today={today}
          latest
          className="hub-card"
        >
          <div className="mt-1 border-t border-border pt-4">
            <StatementDetail breakdown={latest.breakdown} currency={card.currency} />
          </div>
        </StatementListItem>
      </div>
      {earlier.length ? (
        <>
          <h2 className="text-lg font-semibold">Anteriores</h2>
          <div className="grid grid-cols-1 items-start gap-4 @2xl:grid-cols-2 @5xl:grid-cols-3">
            {earlier.map((statement) => (
              <EarlierStatement
                key={statement.id}
                statement={statement}
                currency={card.currency}
                today={today}
              />
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

/** Full-page statement history; shares the detail query so it is usually warm. */
export function StatementsHistoryPage({ id }: { id: string }) {
  const card = useQuery({
    queryKey: ["credit-card", id],
    queryFn: () => clientFetch<CreditCardDetail>(`/me/credit-cards/${id}`),
  });

  if (card.isLoading) {
    return <div className="h-40 animate-pulse rounded-2xl bg-surface-sunken" />;
  }

  if (!card.data) {
    return (
      <div className="flex flex-col items-center gap-3 py-12 text-center">
        <p className="text-text-muted">No pudimos cargar esta tarjeta.</p>
        <Button variant="secondary" onClick={() => void card.refetch()}>
          Reintentar
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col">
        <h1 className="text-[1.375rem] font-bold tracking-tight">Extractos</h1>
        <span className="text-sm text-text-muted">
          {card.data.nickname}. Un extracto por cada corte.
        </span>
      </div>
      <Statements card={card.data} today={todayLocal()} />
    </div>
  );
}

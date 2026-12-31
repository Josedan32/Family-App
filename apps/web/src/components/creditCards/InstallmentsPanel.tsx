"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { clientFetch } from "@/lib/api/client";
import type { CreditCardDetail } from "@/lib/creditCards";
import { formatMoney } from "@/lib/money";

import { CardSection } from "./CardSection";

/** How many a phone shows before asking for the rest. */
const FEW = 5;

/** Only the card's detail brings its purchases, so this block loads and fails
 *  on its own: how much to pay never waits for it. */
export function InstallmentsPanel({ cardId }: { cardId: string }) {
  const [all, setAll] = useState(false);
  const card = useQuery({
    queryKey: ["credit-card", cardId],
    queryFn: () => clientFetch<CreditCardDetail>(`/me/credit-cards/${cardId}`),
  });
  const pending = card.data?.purchases.filter(
    (purchase) => (purchase.installments_total ?? 1) > 1 && purchase.remaining_minor > 0,
  );

  return (
    <CardSection title="Compras a cuotas">
      {card.isLoading ? (
        <div className="h-11 animate-pulse rounded-xl bg-surface-sunken" />
      ) : !card.data || !pending ? (
        <div className="flex items-center justify-between gap-3 text-sm text-text-muted">
          No pudimos cargar tus cuotas.
          <button
            type="button"
            onClick={() => void card.refetch()}
            className="hub-press min-h-11 flex-none rounded-xl bg-brand-tint px-3.5 font-semibold text-brand"
          >
            Reintentar
          </button>
        </div>
      ) : pending.length === 0 ? (
        <p className="-mt-1 text-sm text-text-muted">No tienes cuotas pendientes.</p>
      ) : (
        <>
          <ul className={`flex flex-col gap-3 ${all ? "" : "max-md:[&>li:nth-child(n+6)]:hidden"}`}>
            {pending.map((purchase) => (
              <li key={purchase.id} className="flex items-start justify-between gap-3">
                <span className="flex min-w-0 flex-col">
                  <span className="[overflow-wrap:anywhere]">{purchase.description}</span>
                  <span className="text-sm text-text-muted">
                    Van {purchase.installments_billed} de {purchase.installments_total} cuotas
                  </span>
                </span>
                <span className="flex flex-none flex-col text-right">
                  <span className="tabular font-bold">
                    {formatMoney(purchase.remaining_minor, card.data.currency)}
                  </span>
                  <span className="text-sm text-text-muted">por pagar</span>
                </span>
              </li>
            ))}
          </ul>
          {pending.length > FEW && !all ? (
            <button
              type="button"
              onClick={() => setAll(true)}
              className="hub-press min-h-11 text-sm font-semibold text-brand md:hidden"
            >
              Ver las {pending.length} compras
            </button>
          ) : null}
        </>
      )}
    </CardSection>
  );
}

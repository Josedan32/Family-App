"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  PaymentsTab,
  PurchasesTab,
  StatementsTab,
} from "@/components/creditCards/ActivityLists";
import { BankFiguresForm } from "@/components/creditCards/BankFiguresForm";
import { BilledSheet } from "@/components/creditCards/BilledSheet";
import { CardForm } from "@/components/creditCards/CardForm";
import { CardFace, finishFor } from "@/components/creditCards/CardDeck";
import { ConfirmSheet } from "@/components/creditCards/ConfirmSheet";
import { PaymentForm } from "@/components/creditCards/PaymentForm";
import { PaymentPanel } from "@/components/creditCards/PaymentPanel";
import { PurchaseForm } from "@/components/creditCards/PurchaseForm";
import { StandingPill } from "@/components/creditCards/StandingPill";
import { Button } from "@/components/ui/Button";
import { IconChevronRight } from "@/components/ui/Icons";
import { Sheet } from "@/components/ui/Sheet";
import { Tabs } from "@/components/ui/Tabs";
import { CreditPanel } from "@/components/creditCards/CreditPanel";
import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { useMediaQuery } from "@/lib/useMediaQuery";
import {
  byNearestDue,
  type CreditCard,
  type CreditCardDetail,
  type CreditCardStatement,
} from "@/lib/creditCards";
import { formatDayMonth, formatDayMonthYear, todayLocal } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { pushToast } from "@/lib/toast";
import { StickyActions } from "@/components/ui/StickyActions";

const TABS = [
  { id: "purchases", label: "Compras" },
  { id: "payments", label: "Pagos" },
  { id: "statements", label: "Extractos" },
] as const;

type TabId = (typeof TABS)[number]["id"];
type OpenSheet = "purchase" | "opening" | "payment" | "compare" | "edit" | "cancel";
type Billed = {
  kind: "purchase" | "payment";
  entry: { title: string; detail: string; amountMinor: number };
  statement: CreditCardStatement;
};

/** What the member is being asked about before it goes. */
type Deleting = { kind: "purchase" | "payment"; id: string; title: string; amountMinor: number };

export function CardDetailPage({ id }: { id: string }) {
  const today = todayLocal();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [tab, setTab] = useState<TabId>("purchases");
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const [deleting, setDeleting] = useState<Deleting | null>(null);
  const [billed, setBilled] = useState<Billed | null>(null);
  const wide = useMediaQuery("(min-width: 1024px)", false);

  const card = useQuery({
    queryKey: ["credit-card", id],
    queryFn: () => clientFetch<CreditCardDetail>(`/me/credit-cards/${id}`),
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ["credit-card", id] });
    await queryClient.invalidateQueries({ queryKey: ["credit-cards"] });
  };

  // A 409 means this page's card is stale: a statement closed over the entry
  // after it loaded. Refetch, then show the statement that really holds it.
  const explainBilled = async (
    kind: Billed["kind"],
    entry: Billed["entry"],
    countsOn: string,
  ) => {
    await invalidate();
    const fresh = queryClient.getQueryData<CreditCardDetail>(["credit-card", id]);
    const statement = fresh?.statements.find(
      (s) => s.cycle_starts_on <= countsOn && countsOn <= s.cycle_ends_on,
    );
    if (statement) setBilled({ kind, entry, statement });
    else
      pushToast({
        message: "No se pudo borrar: el movimiento ya está en un extracto cerrado",
        type: "warning",
      });
  };

  const removePurchase = useMutation({
    mutationFn: (purchaseId: string) =>
      clientFetch(
        `/me/credit-cards/${id}/purchases/${purchaseId}`,
        { method: "DELETE" },
        { quietOn: ["purchase_already_billed"] },
      ),
    onSuccess: async () => {
      await invalidate();
      pushToast({ message: "Compra borrada", type: "success" });
    },
    onError: (error, purchaseId) => {
      const purchase = card.data?.purchases.find((p) => p.id === purchaseId);
      if (purchase && error instanceof ApiError && error.type === "purchase_already_billed") {
        void explainBilled(
          "purchase",
          {
            title: purchase.description,
            detail: formatDayMonthYear(purchase.purchased_on),
            amountMinor: purchase.amount_minor,
          },
          purchase.counts_on,
        );
      }
    },
  });

  const removePayment = useMutation({
    mutationFn: (paymentId: string) =>
      clientFetch(
        `/me/credit-cards/${id}/payments/${paymentId}`,
        { method: "DELETE" },
        { quietOn: ["payment_already_billed"] },
      ),
    onSuccess: async () => {
      await invalidate();
      pushToast({ message: "Pago borrado", type: "success" });
    },
    onError: (error, paymentId) => {
      const payment = card.data?.payments.find((p) => p.id === paymentId);
      if (payment && error instanceof ApiError && error.type === "payment_already_billed") {
        void explainBilled(
          "payment",
          {
            title: "Pago",
            detail: formatDayMonthYear(payment.paid_on),
            amountMinor: payment.amount_minor,
          },
          payment.counts_on,
        );
      }
    },
  });

  const cancel = useMutation({
    mutationFn: () =>
      clientFetch(
        `/me/credit-cards/${id}`,
        { method: "PATCH", body: JSON.stringify({ status: "cancelled" }) },
        { quietOn: ["credit_card_has_balance"] },
      ),
    onSuccess: async () => {
      pushToast({ message: "Tarjeta cancelada", type: "success" });
      router.push("/finanzas/tarjetas");
      await invalidate();
    },
  });
  const cancelError = !cancel.error
    ? undefined
    : cancel.error instanceof ApiError && cancel.error.type === "credit_card_has_balance"
      ? "Esta tarjeta todavía tiene deuda. Págala y vuelve a intentarlo."
      : cancel.error.message;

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

  const data = card.data;
  const editable = data.status !== "cancelled";
  const closeSheet = () => setSheet(null);
  const askPurchase = (purchaseId: string) => {
    const purchase = data.purchases.find((p) => p.id === purchaseId);
    if (!purchase) return;
    setDeleting({
      kind: "purchase", id: purchaseId, title: purchase.description, amountMinor: purchase.amount_minor,
    });
  };
  const askPayment = (paymentId: string) => {
    const payment = data.payments.find((p) => p.id === paymentId);
    if (!payment) return;
    setDeleting({
      kind: "payment", id: paymentId, title: `Pago del ${formatDayMonth(payment.paid_on)}`,
      amountMinor: payment.amount_minor,
    });
  };
  const listProps = { card: data, today, editable };

  const listed = byNearestDue(queryClient.getQueryData<CreditCard[]>(["credit-cards"]) ?? []);
  const finish = finishFor(listed.findIndex((other) => other.id === id));

  const payButtons = (
    <>
      <Button className="hub-press !px-1 text-sm" onClick={() => setSheet("payment")}>
        Registrar pago
      </Button>
      <Button variant="secondary" className="hub-press !px-1 text-sm" onClick={() => setSheet("purchase")}>
        Agregar compra
      </Button>
    </>
  );
  const creditSummary = (
    <div className="flex-none">
      <CreditPanel card={data} withLimit />
    </div>
  );
  const editButton = (
    <Button variant="secondary" className="hub-press flex-none" onClick={() => setSheet("edit")}>
      Editar
    </Button>
  );
  const cancelButton = editable ? (
    <button
      type="button"
      onClick={() => {
        cancel.reset();
        setSheet("cancel");
      }}
      className="hub-press min-h-11 flex-none self-center px-4 text-sm font-semibold text-danger"
    >
      Cancelar tarjeta
    </button>
  ) : null;

  return (
    // One column on a phone. From `lg` two, each scrolling by itself.
    <div className="flex flex-col gap-4 lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[22rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
      <div className="flex flex-col gap-3 lg:min-h-0 lg:overflow-y-auto">
        <div aria-hidden="true" className="card-deck mx-auto w-full max-w-[20rem] flex-none">
          <div data-front="true" className="card-slot aspect-[1.586/1]">
            <CardFace card={data} finish={finish} />
          </div>
        </div>
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-1 flex-col">
            <h1 className="text-[1.375rem] font-bold tracking-tight">{data.nickname}</h1>
            <span className="text-sm text-text-muted">
              {data.bank_label} · corte el {data.statement_cutoff_day} · cupo{" "}
              {formatMoney(data.credit_limit_minor, data.currency)}
            </span>
          </div>
          {editable ? editButton : <StandingPill card={data} today={today} />}
        </div>
        {wide && editable ? (
          <div className="grid flex-none grid-cols-2 gap-2">{payButtons}</div>
        ) : null}
        {wide ? creditSummary : null}
        {wide ? cancelButton : null}
      </div>

      <div className="flex flex-col gap-3 lg:min-h-0 lg:overflow-y-auto">
        {editable ? (
          <div className="flex-none">
            <PaymentPanel
              card={data}
              today={today}
              onOpening={() => setSheet("opening")}
              onCompare={() => setSheet("compare")}
            />
          </div>
        ) : null}
        {/* On a phone what is due comes first, clear of the bar below. */}
        {wide ? null : creditSummary}

        <div className="flex flex-col gap-3 lg:min-h-[16rem] lg:flex-1">
      <Tabs tabs={TABS} active={tab} onChange={(next) => setTab(next as TabId)} />

      <div role="tabpanel" className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        {tab === "purchases" ? (
          <PurchasesTab {...listProps} onDelete={askPurchase} />
        ) : tab === "payments" ? (
          <PaymentsTab {...listProps} onDelete={askPayment} />
        ) : (
          <div className="flex flex-col gap-3">
            <StatementsTab card={data} today={today} />
            {data.statements.length ? (
              <Link
                href={`/finanzas/tarjetas/${id}/extractos`}
                className="flex min-h-11 items-center gap-1 self-center text-sm font-semibold text-brand"
              >
                Ver historial completo
              <IconChevronRight />
              </Link>
            ) : null}
          </div>
        )}
      </div>
        </div>
      </div>

      {wide ? null : cancelButton}
      {!wide && editable ? (
        // Clear of the bottom menu and of its round button, which stands above it.
        <StickyActions className="grid grid-cols-2 gap-2">
          {payButtons}
        </StickyActions>
      ) : null}

      {sheet === "purchase" || sheet === "opening" ? (
        <Sheet open onClose={closeSheet} title="Agregar a la tarjeta">
          <PurchaseForm card={data} initialKind={sheet} onDone={closeSheet} />
        </Sheet>
      ) : null}
      {sheet === "payment" ? (
        <Sheet open onClose={closeSheet} title="Registrar pago">
          <PaymentForm card={data} onDone={closeSheet} />
        </Sheet>
      ) : null}

      {sheet === "compare" && data.latest_statement ? (
        <Sheet open onClose={closeSheet} title="Comparar con tu extracto">
          <BankFiguresForm card={data} statement={data.latest_statement} onDone={closeSheet} />
        </Sheet>
      ) : null}
      {sheet === "edit" ? (
        <Sheet open onClose={closeSheet} title="Editar tarjeta">
          <CardForm card={data} onDone={closeSheet} />
        </Sheet>
      ) : null}
      {sheet === "cancel" && data.total_debt_minor > 0 ? (
        <Sheet open onClose={closeSheet} title="Primero paga la deuda">
          <div className="flex flex-col gap-5">
            <p className="text-text-muted">
              Debes {formatMoney(data.total_debt_minor, data.currency)} en esta tarjeta. Podrás
              cancelarla cuando quede en cero.
            </p>
            <Button onClick={() => setSheet("payment")}>Registrar pago</Button>
          </div>
        </Sheet>
      ) : sheet === "cancel" ? (
        <ConfirmSheet
          title="¿Cancelar esta tarjeta?"
          confirmLabel="Sí, cancelar"
          pending={cancel.isPending}
          error={cancelError}
          onClose={closeSheet}
          onConfirm={() => cancel.mutate()}
        >
          <p>
            {data.nickname} deja de aparecer en tus tarjetas y ya no podrás agregarle compras ni
            pagos. Esto no la cancela en tu banco.
          </p>
        </ConfirmSheet>
      ) : null}

      {deleting ? (
        <ConfirmSheet
          title={deleting.kind === "purchase" ? "¿Borrar esta compra?" : "¿Borrar este pago?"}
          confirmLabel="Sí, borrar"
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            setDeleting(null);
            if (deleting.kind === "purchase") removePurchase.mutate(deleting.id);
            else removePayment.mutate(deleting.id);
          }}
        >
          <p>
            {deleting.title}, {formatMoney(deleting.amountMinor, data.currency)}. No se puede
            deshacer.
          </p>
        </ConfirmSheet>
      ) : null}

      {billed ? (
        <BilledSheet
          open
          kind={billed.kind}
          entry={billed.entry}
          statement={billed.statement}
          currency={data.currency}
          onClose={() => setBilled(null)}
          onViewStatement={() => {
            setTab("statements");
            setBilled(null);
          }}
        />
      ) : null}
    </div>
  );
}

"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { CategoryPicker } from "@/components/finance/CategoryPicker";
import { MoneyDisplay } from "@/components/finance/MoneyDisplay";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { LoadError } from "@/components/ui/LoadError";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Sheet } from "@/components/ui/Sheet";
import { clientFetch } from "@/lib/api/client";
import { formatDayMonthYear } from "@/lib/dates";
import { pushToast } from "@/lib/toast";

interface OwnContribution {
  id: string;
  amount_minor: number;
  currency: string;
  paid_on: string;
  note: string | null;
  category_ids: string[];
  /** Paid as a household expense, which changes and goes with it. */
  in_kind: boolean;
}

const DELETE_IN_KIND = "¿Eliminar este aporte? También se borra el gasto del hogar.";

interface Category {
  id: string;
  name: string;
  kind: string;
  is_contribution_category: boolean;
}

function EditContributionSheet({
  contribution,
  onClose,
}: {
  contribution: OwnContribution;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [amount, setAmount] = useState(contribution.amount_minor);
  const [paidOn, setPaidOn] = useState(contribution.paid_on);
  const [note, setNote] = useState(contribution.note ?? "");
  const [categoryIds, setCategoryIds] = useState<string[]>(contribution.category_ids ?? []);

  const categories = useQuery({
    queryKey: ["categories", "expense"],
    queryFn: () => clientFetch<Category[]>("/categories?kind=expense"),
    enabled: !contribution.in_kind,
  });

  const update = useMutation({
    mutationFn: () =>
      clientFetch(`/contributions/${contribution.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          amount_minor: amount,
          paid_on: paidOn,
          note: note || null,
          ...(contribution.in_kind ? {} : { category_ids: categoryIds }),
        }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["own-contributions"] });
      router.refresh();
      pushToast({ message: "Aporte actualizado", type: "success" });
      onClose();
    },
  });

  return (
    <Sheet open onClose={onClose} title="Editar aporte">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          update.mutate();
        }}
      >
        <MoneyInput
          label="Monto"
          value={amount}
          onChange={setAmount}
          currency={contribution.currency}
          kind="expense"
          required
        />
        <Input
          label="Fecha"
          type="date"
          required
          value={paidOn}
          onChange={(event) => setPaidOn(event.target.value)}
        />
        <Input
          label="Nota (opcional)"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        {contribution.in_kind ? (
          <p className="text-sm text-text-muted">La categoría se cambia en Gastos del hogar.</p>
        ) : (
          <CategoryPicker
            categories={categories.data}
            mode="multi"
            value={categoryIds}
            onChange={setCategoryIds}
            label="Categorías (opcional, elige una o más)"
          />
        )}
        {update.isError ? (
          <p role="alert" className="text-sm text-danger">
            {(update.error as Error).message}
          </p>
        ) : null}
        <Button type="submit" disabled={update.isPending || amount <= 0}>
          {update.isPending ? "Guardando…" : "Guardar cambios"}
        </Button>
      </form>
    </Sheet>
  );
}

function ContributionRow({ contribution }: { contribution: OwnContribution }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const remove = useMutation({
    mutationFn: () => clientFetch(`/contributions/${contribution.id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["own-contributions"] });
      router.refresh();
      pushToast({ message: "Aporte eliminado", type: "info" });
    },
  });

  return (
    <div className="flex flex-wrap items-center gap-2 p-4">
      <div className="flex min-w-24 flex-1 flex-col gap-0.5">
        <span className="text-xs tracking-wide text-text-muted">{formatDayMonthYear(contribution.paid_on)}</span>
        {contribution.note ? (
          <span className="text-sm text-text-muted">{contribution.note}</span>
        ) : null}
      </div>
      <MoneyDisplay
        amountMinor={contribution.amount_minor}
        currency={contribution.currency}
        className="font-bold"
      />
      {confirmingDelete ? (
        <div
          role={contribution.in_kind ? "group" : undefined}
          aria-label={contribution.in_kind ? DELETE_IN_KIND : undefined}
          className={`flex items-center gap-2 ${contribution.in_kind ? "basis-full flex-wrap justify-end" : "flex-none"}`}
        >
          {contribution.in_kind ? (
            <span className="min-w-32 flex-1 text-sm text-text-muted">{DELETE_IN_KIND}</span>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            // It takes the focus, so the page scrolls it clear of the bottom nav.
            autoFocus={contribution.in_kind}
            className="scroll-mb-[calc(5.5rem+env(safe-area-inset-bottom,0px))]"
            onClick={() => setConfirmingDelete(false)}
          >
            No
          </Button>
          <Button
            type="button"
            variant="danger"
            className={contribution.in_kind ? "ignore-double-tap" : ""}
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Sí
          </Button>
        </div>
      ) : (
        <div className="flex flex-none items-center gap-2">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="min-h-11 text-sm font-semibold text-brand"
          >
            Editar
          </button>
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            className="min-h-11 text-sm font-semibold text-danger"
          >
            Eliminar
          </button>
        </div>
      )}

      {editing ? (
        <EditContributionSheet contribution={contribution} onClose={() => setEditing(false)} />
      ) : null}
    </div>
  );
}

export function MyContributions({ periodId }: { periodId: string }) {
  const contributions = useQuery({
    queryKey: ["own-contributions", periodId],
    queryFn: () => clientFetch<OwnContribution[]>(`/contribution-periods/${periodId}/contributions/mine`),
  });

  if (contributions.isLoading || contributions.data?.length === 0) return null;

  return (
    <div className="flex flex-col gap-2 lg:w-[22.5rem] lg:flex-none">
      <h2 className="text-sm font-semibold">Mis aportes</h2>
      {!contributions.data ? (
        <LoadError onRetry={() => void contributions.refetch()} />
      ) : (
        <Card flush className="flex flex-col divide-y divide-border">
          {contributions.data.map((contribution) => (
            <ContributionRow key={contribution.id} contribution={contribution} />
          ))}
        </Card>
      )}
    </div>
  );
}

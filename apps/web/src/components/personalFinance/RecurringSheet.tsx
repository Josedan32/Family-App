"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { flushSync } from "react-dom";

import { MoneyDisplay } from "@/components/finance/MoneyDisplay";
import { Button } from "@/components/ui/Button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconClock } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { Sheet } from "@/components/ui/Sheet";
import { clientFetch } from "@/lib/api/client";
import { formatDayMonthYear } from "@/lib/dates";
import { frequencyLabel, RECURRING_RULES_KEY } from "@/lib/recurring";
import { pushToast } from "@/lib/toast";

import { RecurringRuleForm } from "./RecurringRuleForm";
import { PERSONAL_FINANCE_KEY } from "./useFinanceOverview";
import { ruleTitle, useRecurringRules, type RecurringRule } from "./useRecurringRules";

function RuleRow({ rule, onEdit }: { rule: RecurringRule; onEdit: () => void }) {
  const queryClient = useQueryClient();
  const title = ruleTitle(rule);
  const path = `/me/recurring-rules/${rule.id}`;

  const toggle = useMutation({
    mutationFn: () =>
      clientFetch(`${path}/${rule.is_active ? "pause" : "resume"}`, { method: "POST" }),
    onSuccess: async () => {
      // A paused one is no longer among the next payments.
      void queryClient.invalidateQueries({ queryKey: PERSONAL_FINANCE_KEY });
      await queryClient.invalidateQueries({ queryKey: RECURRING_RULES_KEY });
    },
  });
  const remove = useMutation({
    mutationFn: () => clientFetch(path, { method: "DELETE" }),
    onSuccess: async () => {
      pushToast({ message: "Recurrente eliminado", type: "info" });
      // Its movements stay, but they no longer say that they repeat.
      await Promise.all(
        [RECURRING_RULES_KEY, PERSONAL_FINANCE_KEY, ["transactions"]].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
  });
  const busy = toggle.isPending || remove.isPending;

  return (
    <li className="flex flex-col gap-2 py-4 first:pt-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="min-w-0 break-words font-semibold">{title}</span>
        <MoneyDisplay
          amountMinor={rule.amount_minor}
          currency={rule.currency}
          kind={rule.kind === "income" ? "income" : "expense"}
          className="whitespace-nowrap font-semibold"
        />
      </div>
      <p className="text-sm text-text-muted">
        {frequencyLabel(rule.frequency)} ·{" "}
        {rule.is_active ? `Próximo: ${formatDayMonthYear(rule.next_on)}` : "En pausa"}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          aria-label={`${rule.is_active ? "Pausar" : "Reanudar"} ${title}`}
          // Not `disabled`, which would drop the focus of whoever just pressed it.
          aria-disabled={busy}
          onClick={() => {
            if (!busy) toggle.mutate();
          }}
        >
          {rule.is_active ? "Pausar" : "Reanudar"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          aria-label={`Editar ${title}`}
          onClick={onEdit}
        >
          Editar
        </Button>
        <ConfirmButton
          label="Eliminar"
          accessibleLabel={`Eliminar ${title}`}
          question={`¿Eliminar ${title}? Los movimientos ya creados se quedan.`}
          confirmLabel="Sí, eliminar"
          pending={busy}
          onConfirm={() => remove.mutate()}
        />
      </div>
      {toggle.isError || remove.isError ? (
        <p role="alert" className="text-sm text-danger">
          No se guardó el cambio. Inténtalo de nuevo.
        </p>
      ) : null}
    </li>
  );
}

function RuleList({
  onEdit,
  onAdd,
}: {
  onEdit: (rule: RecurringRule) => void;
  onAdd: () => void;
}) {
  const query = useRecurringRules();

  if (query.isLoading) {
    return (
      <div role="status" aria-label="Cargando recurrentes">
        <div className="h-40 animate-pulse rounded-xl bg-surface-sunken" />
      </div>
    );
  }
  if (!query.data) return <LoadError onRetry={() => void query.refetch()} />;
  if (query.data.length === 0) {
    return (
      <EmptyState
        icon={<IconClock />}
        message="Aún no tienes recurrentes. Registra un movimiento y marca «Se repite»."
        action={
          <Button type="button" onClick={onAdd}>
            Registrar movimiento
          </Button>
        }
      />
    );
  }
  return (
    <ul aria-label="Recurrentes" className="flex flex-col divide-y divide-border">
      {query.data.map((rule) => (
        <RuleRow key={rule.id} rule={rule} onEdit={() => onEdit(rule)} />
      ))}
    </ul>
  );
}

/** What repeats by itself. Editing takes the list's place instead of stacking a sheet. */
export function RecurringSheet({
  open,
  onClose,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  /** Takes the member to wherever a movement is recorded. */
  onAdd?: () => void;
}) {
  const [editing, setEditing] = useState<RecurringRule | null>(null);
  const close = () => {
    setEditing(null);
    onClose();
  };

  return (
    <Sheet
      animated
      open={open}
      onClose={close}
      title={editing ? "Editar recurrente" : "Recurrentes"}
    >
      {editing ? (
        <RecurringRuleForm rule={editing} onDone={() => setEditing(null)} />
      ) : (
        <RuleList
          onEdit={setEditing}
          onAdd={() => {
            // Closing gives the focus back to the button: only then can it move on.
            flushSync(close);
            onAdd?.();
          }}
        />
      )}
    </Sheet>
  );
}

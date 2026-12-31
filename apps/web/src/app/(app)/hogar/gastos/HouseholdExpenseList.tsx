"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import {
  HouseholdExpenseRow,
  type HouseholdExpense,
} from "@/components/finance/HouseholdExpenseRow";
import { HouseholdExpensesTable } from "@/components/finance/tables";
import { Button } from "@/components/ui/Button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Sheet } from "@/components/ui/Sheet";
import { clientFetch } from "@/lib/api/client";
import { AT_ONCE, tellNotSaved } from "@/lib/api/notSaved";
import { pushToast } from "@/lib/toast";
import { useViewMode } from "@/lib/viewMode";

import { EditExpenseForm } from "./EditExpenseForm";

/** How many a phone shows before asking for the rest. */
const FEW = 8;

interface Me {
  id: string;
  role: string;
}

/** The API's own rule (services/household_expenses.py), to offer only what it takes. */
function canCorrect(expense: HouseholdExpense, me: Me): boolean {
  if (me.role === "guest") return false;
  return expense.funding === "pot" || me.role === "admin" || expense.paid_by_member_id === me.id;
}

function deleteQuestion(expense: HouseholdExpense, me: Me): string {
  if (expense.funding === "pot") return "¿Eliminar este gasto? El dinero vuelve al pozo.";
  const whose =
    expense.paid_by_member_id === me.id ? "tus gastos" : `los gastos de ${expense.paid_by_name}`;
  const contribution = expense.contribution_id ? ", y se quita el aporte" : "";
  return `¿Eliminar este gasto? También se quita de ${whose}${contribution}.`;
}

/** Client-side also because the view mode lives on this device. */
export function HouseholdExpenseList({
  expenses,
  me,
}: {
  expenses: HouseholdExpense[];
  me: Me;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<HouseholdExpense | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const listRef = useRef<HTMLDivElement>(null);
  const table = useViewMode() === "table";
  const [all, setAll] = useState(false);
  const [correcting, setCorrecting] = useState(false);

  function readAgain() {
    startRefresh(() => router.refresh());
    // What someone paid is also a movement of theirs, and maybe a contribution.
    for (const key of ["transactions", "personal-finance", "own-contributions"]) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  }

  const remove = useMutation({
    ...AT_ONCE,
    mutationFn: (id: string) => clientFetch(`/household-expenses/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      pushToast({ message: "Gasto eliminado", type: "info" });
      // What had the focus is about to go with the expense.
      listRef.current?.focus();
      readAgain();
    },
    onError: tellNotSaved,
  });
  const busy = remove.isPending || refreshing;

  const actions = (expense: HouseholdExpense) =>
    canCorrect(expense, me) ? (
      <>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => setEditing(expense)}>
          Editar
        </Button>
        <ConfirmButton
          label="Eliminar"
          pendingLabel={remove.variables === expense.id ? "Eliminando…" : undefined}
          question={deleteQuestion(expense, me)}
          confirmLabel="Sí, eliminar"
          pending={busy}
          onConfirm={() => remove.mutate(expense.id)}
        />
      </>
    ) : null;

  return (
    <div
      ref={listRef}
      role="region"
      aria-label="Lista de gastos del hogar"
      tabIndex={-1}
      className="outline-none"
    >
      {table ? (
        <HouseholdExpensesTable expenses={expenses} actions={actions} />
      ) : (
        <>
          {expenses.some((expense) => canCorrect(expense, me)) ? (
            <div className="flex justify-end md:hidden">
              <button
                type="button"
                aria-pressed={correcting}
                onClick={() => setCorrecting(!correcting)}
                className="hub-press min-h-11 px-2 text-sm font-semibold text-brand"
              >
                {correcting ? "Listo" : "Corregir"}
              </button>
            </div>
          ) : null}
          <ul
            className={`flex flex-col gap-2 ${all ? "" : "max-md:[&>li:nth-child(n+9)]:hidden"} ${
              correcting ? "" : "max-md:[&_.expense-actions]:hidden"
            }`}
          >
            {expenses.map((expense) => (
              <HouseholdExpenseRow key={expense.id} expense={expense} actions={actions(expense)} />
            ))}
          </ul>
          {expenses.length > FEW && !all ? (
            <div className="flex justify-center md:hidden">
              <button
                type="button"
                onClick={() => setAll(true)}
                className="hub-press min-h-11 px-2 text-sm font-semibold text-brand"
              >
                Ver los {expenses.length} gastos
              </button>
            </div>
          ) : null}
        </>
      )}

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title="Editar gasto">
        {editing ? (
          <EditExpenseForm
            expense={editing}
            onSaved={() => {
              setEditing(null);
              readAgain();
            }}
          />
        ) : null}
      </Sheet>
    </div>
  );
}

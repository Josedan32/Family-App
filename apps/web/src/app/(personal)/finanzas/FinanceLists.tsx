"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { SavingsGoalForm } from "@/components/finance/SavingsGoalForm";
import { AddButton } from "@/components/ui/AddButton";
import { Sheet } from "@/components/ui/Sheet";

import { DebtsPanel } from "./DebtsPanel";
import { SavingsPanel } from "./SavingsPanel";

type TabId = "savings" | "debts";

const TITLE: Record<TabId, string> = { savings: "Ahorros", debts: "Deudas" };

const CREATE_LABEL: Record<TabId, string> = {
  savings: "Crear una meta",
  debts: "Registrar una deuda",
};

export function FinanceLists({ tab }: { tab: TabId }) {
  const router = useRouter();
  const [goalSheetOpen, setGoalSheetOpen] = useState(false);

  /** Savings opens a sheet — its form is short. A debt's has grown enough
   * fields that a page of its own reads better. */
  function openCreateFlow() {
    if (tab === "debts") router.push("/finanzas/deudas/nueva");
    else setGoalSheetOpen(true);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[1.75rem] font-bold leading-9 tracking-tight">{TITLE[tab]}</h1>
        <AddButton onClick={openCreateFlow}>{CREATE_LABEL[tab]}</AddButton>
      </div>

      {tab === "savings" ? (
        <SavingsPanel onCreate={openCreateFlow} />
      ) : (
        <DebtsPanel onCreate={openCreateFlow} />
      )}

      <Sheet open={goalSheetOpen} onClose={() => setGoalSheetOpen(false)} title="Nueva meta de ahorro">
        <SavingsGoalForm onDone={() => setGoalSheetOpen(false)} />
      </Sheet>
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { GoalForm } from "@/components/finance/GoalForm";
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

/** What the guided tour points at. */
const ANCHORS = {
  savings: { add: "savings.add", list: "savings.list" },
  debts: { add: "debts.add", list: "debts.list" },
} as const;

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
    <div data-wide className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[1.75rem] font-bold leading-9 tracking-tight">{TITLE[tab]}</h1>
        <AddButton tour={ANCHORS[tab].add} onClick={openCreateFlow}>{CREATE_LABEL[tab]}</AddButton>
      </div>

      <div data-tour={ANCHORS[tab].list}>
        {tab === "savings" ? (
          <SavingsPanel onCreate={openCreateFlow} />
        ) : (
          <DebtsPanel onCreate={openCreateFlow} />
        )}
      </div>

      <Sheet open={goalSheetOpen} onClose={() => setGoalSheetOpen(false)} title="Nueva meta de ahorro">
        <GoalForm onDone={() => setGoalSheetOpen(false)} />
      </Sheet>
    </div>
  );
}

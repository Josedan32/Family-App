"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { IconPlus } from "@/components/ui/Icons";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Sheet } from "@/components/ui/Sheet";
import { clientFetch } from "@/lib/api/client";
import { pushToast } from "@/lib/toast";

import { DebtsPanel } from "./DebtsPanel";
import { SavingsPanel } from "./SavingsPanel";

type TabId = "savings" | "debts";

const TITLE: Record<TabId, string> = { savings: "Ahorros", debts: "Deudas" };

const CREATE_LABEL: Record<TabId, string> = {
  savings: "Crear una meta",
  debts: "Registrar una deuda",
};

const CURRENCY = "COP";

const PRIORITY_OPTIONS: { value: "alta" | "media" | "baja"; label: string }[] = [
  { value: "alta", label: "Alta" },
  { value: "media", label: "Media" },
  { value: "baja", label: "Baja" },
];

function SavingsGoalForm({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [target, setTarget] = useState(0);
  const [targetTouched, setTargetTouched] = useState(false);
  const [targetDate, setTargetDate] = useState("");
  const [priority, setPriority] = useState<"alta" | "media" | "baja">("media");

  const nameError = nameTouched && !name ? "Ponle un nombre a la meta" : undefined;
  const targetError = targetTouched && target <= 0 ? "Ingresa un monto mayor a cero" : undefined;
  const canSubmit = !!name && target > 0;

  const create = useMutation({
    mutationFn: () =>
      clientFetch("/me/savings-goals", {
        method: "POST",
        body: JSON.stringify({
          name,
          target_amount_minor: target,
          target_date: targetDate || null,
          priority,
        }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["savings-goals"] });
      pushToast({ message: "Meta creada", type: "success" });
      onDone();
    },
  });

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        setNameTouched(true);
        setTargetTouched(true);
        if (canSubmit) create.mutate();
      }}
    >
      <Input
        label="Nombre"
        required
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => setNameTouched(true)}
        error={nameError}
      />
      <MoneyInput
        label="Meta"
        value={target}
        onChange={setTarget}
        onBlur={() => setTargetTouched(true)}
        currency={CURRENCY}
        kind="savings"
        error={targetError}
        required
      />
      <Input
        label="Fecha meta (opcional)"
        type="date"
        value={targetDate}
        onChange={(e) => setTargetDate(e.target.value)}
        helperText="Para calcular los días restantes hasta la meta."
      />
      <div role="radiogroup" aria-label="Prioridad" className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Prioridad</span>
        <div className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-surface p-1">
          {PRIORITY_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={priority === option.value}
              onClick={() => setPriority(option.value)}
              className={`min-h-[44px] rounded-lg text-sm font-semibold ${
                priority === option.value ? "bg-brand text-brand-contrast" : "text-text-muted"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      {create.isError ? (
        <p role="alert" className="text-sm text-danger">
          {(create.error as Error).message}
        </p>
      ) : null}
      <Button type="submit" disabled={create.isPending || !canSubmit}>
        {create.isPending ? "Guardando…" : "Guardar"}
      </Button>
    </form>
  );
}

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
    // The extra space keeps the last row clear of the floating button.
    <div className="relative flex flex-col gap-4 pb-8 md:pb-0">
      <h1 className="text-[1.75rem] font-bold tracking-tight">{TITLE[tab]}</h1>

      {tab === "savings" ? (
        <SavingsPanel onCreate={openCreateFlow} />
      ) : (
        <DebtsPanel onCreate={openCreateFlow} />
      )}

      {/* Floating above the tab bar; safe-area handled by the shell, not here. */}
      <button
        aria-label={CREATE_LABEL[tab]}
        onClick={() => openCreateFlow()}
        className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-10 flex h-14 w-14 items-center justify-center rounded-full bg-brand text-2xl text-brand-contrast shadow-lg active:bg-brand-pressed md:bottom-6"
      >
        <IconPlus />
      </button>

      <Sheet open={goalSheetOpen} onClose={() => setGoalSheetOpen(false)} title="Nueva meta de ahorro">
        <SavingsGoalForm onDone={() => setGoalSheetOpen(false)} />
      </Sheet>
    </div>
  );
}

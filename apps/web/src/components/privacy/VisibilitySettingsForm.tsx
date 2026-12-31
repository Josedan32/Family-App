"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { clientFetch } from "@/lib/api/client";
import { pushToast } from "@/lib/toast";

import { VisibilityBadge, type Level } from "./VisibilityBadge";

export interface VisibilitySettings {
  income: Level;
  expenses: Level;
  savings: Level;
  debts: Level;
  disclosures: string[];
}

const MODULES: { key: keyof Omit<VisibilitySettings, "disclosures">; label: string }[] = [
  { key: "income", label: "Ingresos" },
  { key: "expenses", label: "Gastos" },
  { key: "savings", label: "Ahorros" },
  { key: "debts", label: "Deudas" },
];

const OPTIONS: { value: Level; label: string; hint: string }[] = [
  { value: "private", label: "Privado", hint: "Nadie más ve nada." },
  { value: "summary", label: "Resumen", hint: "Los demás ven solo el total." },
  { value: "public", label: "Público", hint: "Los demás ven cada movimiento." },
];

export function VisibilitySettingsForm({ initial }: { initial: VisibilitySettings }) {
  const [levels, setLevels] = useState(initial);

  const save = useMutation({
    mutationFn: (next: VisibilitySettings) =>
      clientFetch("/me/visibility", {
        method: "PUT",
        body: JSON.stringify({
          income: next.income,
          expenses: next.expenses,
          savings: next.savings,
          debts: next.debts,
        }),
      }),
    onSuccess: () => pushToast({ message: "Configuración guardada", type: "success" }),
  });

  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
      <div className="hub-card flex flex-col divide-y divide-border">
        {MODULES.map(({ key, label }) => (
          <div key={key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4">
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex items-center gap-2">
                <label htmlFor={key} className="font-semibold">
                  {label}
                </label>
                <VisibilityBadge level={levels[key]} />
              </div>
              <p className="text-sm text-text-muted">
                {OPTIONS.find((option) => option.value === levels[key])?.hint}
              </p>
            </div>
            <select
              id={key}
              aria-label={label}
              value={levels[key]}
              onChange={(event) => setLevels({ ...levels, [key]: event.target.value as Level })}
              className="min-h-[44px] w-36 flex-none border border-outline px-3 md:min-h-9 md:!text-sm"
            >
              {OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        ))}
        <div className="flex justify-end p-4">
          <Button className="w-full md:w-auto md:px-12" onClick={() => save.mutate(levels)} disabled={save.isPending}>
            {save.isPending ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </div>

      {/* Verbatim from the API so this copy cannot drift from the rules
          it describes (FR-M3-08). */}
      <section className="flex flex-col gap-2 rounded-2xl bg-surface-sunken p-4">
        {initial.disclosures.map((text) => (
          <p key={text} className="text-sm text-text-muted">
            {text}
          </p>
        ))}
      </section>
    </div>
  );
}

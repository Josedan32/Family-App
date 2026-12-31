"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Segmented } from "@/components/ui/Segmented";
import { clientFetch } from "@/lib/api/client";
import { AT_ONCE, whyNotSaved } from "@/lib/api/notSaved";
import { pushToast } from "@/lib/toast";

import type { Goal } from "./GoalCard";

const NEW_GOAL_CURRENCY = "COP";

const PRIORITY_OPTIONS: { value: Goal["priority"]; label: string }[] = [
  { value: "alta", label: "Alta" },
  { value: "media", label: "Media" },
  { value: "baja", label: "Baja" },
];

/** Creates a goal, or edits the one it is given. */
export function GoalForm({ goal, onDone }: { goal?: Goal; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(goal?.name ?? "");
  const [nameTouched, setNameTouched] = useState(false);
  const [target, setTarget] = useState(goal?.target_amount_minor ?? 0);
  const [targetTouched, setTargetTouched] = useState(false);
  const [targetDate, setTargetDate] = useState(goal?.target_date ?? "");
  const [priority, setPriority] = useState<Goal["priority"]>(goal?.priority ?? "media");

  const nameError = nameTouched && !name ? "Ponle un nombre a la meta" : undefined;
  const targetError = targetTouched && target <= 0 ? "Ingresa un monto mayor a cero" : undefined;
  const canSubmit = !!name && target > 0;

  const save = useMutation({
    ...AT_ONCE,
    mutationFn: () =>
      clientFetch(goal ? `/me/savings-goals/${goal.id}` : "/me/savings-goals", {
        method: goal ? "PATCH" : "POST",
        body: JSON.stringify({
          name,
          target_amount_minor: target,
          target_date: targetDate || null,
          priority,
        }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["savings-goals"] });
      pushToast({ message: goal ? "Meta actualizada" : "Meta creada", type: "success" });
      onDone();
    },
  });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setNameTouched(true);
        setTargetTouched(true);
        if (canSubmit) save.mutate();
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
        currency={goal?.currency ?? NEW_GOAL_CURRENCY}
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
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-text-muted">Prioridad</span>
        <Segmented
          label="Prioridad"
          options={PRIORITY_OPTIONS}
          value={priority}
          onChange={setPriority}
        />
      </div>
      {save.isError ? (
        <p role="alert" className="text-sm text-danger">
          {whyNotSaved(save.error)}
        </p>
      ) : null}
      <Button type="submit" disabled={save.isPending || !canSubmit}>
        {save.isPending ? "Guardando…" : "Guardar"}
      </Button>
    </form>
  );
}

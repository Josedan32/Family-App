"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Sheet } from "@/components/ui/Sheet";
import { clientFetch } from "@/lib/api/client";
import { pushToast } from "@/lib/toast";

/** Only for an administrator, and only while the period is open. */
export function EditGoalButton({
  periodId,
  month,
  goalMinor,
  currency,
}: {
  periodId: string;
  /** Names the button: a list has one per period. */
  month: string;
  goalMinor: number;
  currency: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [goal, setGoal] = useState(goalMinor);
  const [error, setError] = useState<string>();

  const save = useMutation({
    mutationFn: () =>
      clientFetch(`/contribution-periods/${periodId}`, {
        method: "PATCH",
        body: JSON.stringify({ goal_amount_minor: goal }),
      }),
    onSuccess: () => {
      pushToast({ message: "Meta actualizada", type: "success" });
      setOpen(false);
      router.refresh();
    },
    onError: (failure) => setError(failure.message),
  });

  return (
    <>
      <Button
        variant="secondary"
        aria-label={`Corregir meta de ${month}`}
        onClick={() => {
          setGoal(goalMinor);
          setError(undefined);
          setOpen(true);
        }}
      >
        Corregir meta
      </Button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Corregir meta">
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setError(goal > 0 ? undefined : "Ingresa un monto mayor a cero");
            if (goal > 0) save.mutate();
          }}
        >
          <p className="text-sm text-text-muted">{month}</p>
          <MoneyInput
            label="Meta del hogar"
            value={goal}
            onChange={setGoal}
            currency={currency}
            error={error}
          />
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? "Guardando…" : "Guardar meta"}
          </Button>
        </form>
      </Sheet>
    </>
  );
}

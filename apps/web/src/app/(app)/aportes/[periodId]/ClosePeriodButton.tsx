"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/Button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { clientFetch } from "@/lib/api/client";
import { pushToast } from "@/lib/toast";

/**
 * `services/contributions.py::close_period` requires only that the actor be
 * an admin (`require_admin`) — there is no other eligibility check. The
 * disabled reasons below state exactly that rule, not an invented one.
 * ReopenPeriodButton undoes it.
 */
export function ClosePeriodButton({
  periodId,
  isAdmin,
  status,
}: {
  periodId: string;
  isAdmin: boolean;
  status: string;
}) {
  const router = useRouter();

  const close = useMutation({
    mutationFn: () =>
      clientFetch(`/contribution-periods/${periodId}/close`, { method: "POST" }),
    onSuccess: () => {
      pushToast({ message: "Periodo cerrado", type: "success" });
      router.refresh();
    },
  });

  const alreadyClosed = status === "closed";
  const disabledReason = alreadyClosed
    ? "Este periodo ya está cerrado"
    : !isAdmin
      ? "Solo un administrador puede cerrar el periodo"
      : undefined;

  if (disabledReason) {
    return (
      <Button variant="secondary" disabled disabledReason={disabledReason}>
        Cerrar periodo
      </Button>
    );
  }

  return (
    <ConfirmButton
      label="Cerrar periodo"
      pendingLabel="Cerrando…"
      question="¿Cerrar este periodo? Nadie podrá registrar aportes hasta que lo reabras."
      confirmLabel="Sí, cerrar"
      danger={false}
      pending={close.isPending}
      onConfirm={() => close.mutate()}
    />
  );
}

"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Input } from "@/components/ui/Input";
import { clientFetch } from "@/lib/api/client";
import { formatDayMonthYear } from "@/lib/dates";
import { pushToast } from "@/lib/toast";

export interface Absence {
  id: string;
  member_id: string;
  starts_on: string;
  ends_on: string;
  reason: string | null;
}

export function AbsenceForm({ initial }: { initial: Absence[] }) {
  const [absences, setAbsences] = useState(initial);
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [reason, setReason] = useState("");

  const create = useMutation({
    mutationFn: () =>
      clientFetch<Absence>("/me/absences", {
        method: "POST",
        body: JSON.stringify({
          starts_on: startsOn,
          ends_on: endsOn,
          reason: reason.trim() || null,
        }),
      }),
    onSuccess: (created) => {
      pushToast({
        message: "Ausencia registrada. Tus tareas de esos días pasaron a tu familia.",
        type: "success",
      });
      setAbsences((current) => [...current, created]);
      setStartsOn("");
      setEndsOn("");
      setReason("");
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => clientFetch(`/me/absences/${id}`, { method: "DELETE" }),
    onSuccess: (_result, id) => {
      pushToast({ message: "Ausencia eliminada", type: "info" });
      setAbsences((current) => current.filter((absence) => absence.id !== id));
    },
  });

  return (
    <div className="flex flex-col gap-4">
      {absences.length ? (
        <ul className="flex flex-col gap-2">
          {absences.map((absence) => (
            <li key={absence.id}>
              <Card className="flex flex-wrap items-center justify-between gap-2">  
                <div className="flex flex-col">
                  <span className="text-sm font-semibold">
                    {formatDayMonthYear(absence.starts_on)} – {formatDayMonthYear(absence.ends_on)}
                  </span>
                  {absence.reason ? (
                    <span className="text-xs text-text-muted">{absence.reason}</span>
                  ) : null}
                </div>
                <ConfirmButton
                  label="Quitar"
                  question="¿Quitar esta ausencia?"
                  confirmLabel="Sí, quitar"
                  pending={remove.isPending}
                  onConfirm={() => remove.mutate(absence.id)}
                />
              </Card>
            </li>
          ))}
        </ul>
      ) : null}

      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate();
        }}
      >
        <Input
          label="Desde"
          type="date"
          required
          value={startsOn}
          onChange={(event) => setStartsOn(event.target.value)}
        />
        <Input
          label="Hasta"
          type="date"
          required
          value={endsOn}
          onChange={(event) => setEndsOn(event.target.value)}
        />
        <Input
          label="Motivo (opcional)"
          helperText="Opcional. Tu familia ve que no estás; el porqué es cosa tuya."
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
        <Button type="submit" disabled={create.isPending || !startsOn || !endsOn}>
          {create.isPending ? "Guardando…" : "Guardar ausencia"}
        </Button>
      </form>
    </div>
  );
}

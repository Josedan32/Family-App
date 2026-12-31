"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Sheet } from "@/components/ui/Sheet";
import { clientFetch } from "@/lib/api/client";
import { pushToast } from "@/lib/toast";

export function RenameHouseholdButton({ name }: { name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(name);
  const [error, setError] = useState<string>();

  const rename = useMutation({
    mutationFn: () =>
      clientFetch("/households/current", {
        method: "PATCH",
        body: JSON.stringify({ name: draft.trim() }),
      }),
    onSuccess: () => {
      pushToast({ message: "Nombre actualizado", type: "success" });
      setOpen(false);
      router.refresh();
    },
    onError: (failure) => setError(failure.message),
  });

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          setDraft(name);
          setError(undefined);
          setOpen(true);
        }}
      >
        Cambiar nombre
      </Button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Cambiar nombre">
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setError(draft.trim() ? undefined : "Escribe un nombre");
            if (draft.trim()) rename.mutate();
          }}
        >
          <Input
            label="Nombre del hogar"
            maxLength={120}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            error={error}
          />
          <Button type="submit" disabled={rename.isPending}>
            {rename.isPending ? "Guardando…" : "Guardar"}
          </Button>
        </form>
      </Sheet>
    </>
  );
}

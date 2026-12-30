"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { Switch } from "@/components/ui/Switch";
import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { pushToast } from "@/lib/toast";

export function NoticeEmailSwitch({ initial }: { initial: boolean }) {
  const [enabled, setEnabled] = useState(initial);

  const save = useMutation({
    mutationFn: (next: boolean) =>
      clientFetch("/me/hub/notices/settings", {
        method: "PUT",
        body: JSON.stringify({ emails_enabled: next }),
      }),
    onMutate: setEnabled,
    onError: (error, next) => {
      setEnabled(!next);
      // clientFetch only announces failures the server answered.
      if (!(error instanceof ApiError)) {
        pushToast({ message: "No se guardó el cambio. Revisa tu conexión.", type: "danger" });
      }
    },
  });

  return (
    <Switch
      label="Recibir avisos por correo"
      checked={enabled}
      disabled={save.isPending}
      onChange={(next) => save.mutate(next)}
    />
  );
}

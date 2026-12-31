import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { pushToast } from "@/lib/toast";

interface Change {
  key: string;
  enabled: boolean;
}

export function useSwitchModule({ onError }: { onError?: (change: Change) => void } = {}) {
  const router = useRouter();
  return useMutation({
    mutationFn: ({ key, enabled }: Change) =>
      clientFetch(`/modules/${key}`, { method: "PUT", body: JSON.stringify({ enabled }) }),
    // The menus are drawn from what the layout read.
    onSuccess: () => router.refresh(),
    onError: (error, change) => {
      onError?.(change);
      // clientFetch only announces failures the server answered.
      if (!(error instanceof ApiError)) {
        pushToast({ message: "No se guardó el cambio. Revisa tu conexión.", type: "danger" });
      }
    },
  });
}

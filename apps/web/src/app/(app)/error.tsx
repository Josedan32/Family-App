"use client";

import { useRouter } from "next/navigation";
import { startTransition, useCallback, useEffect } from "react";

import { IconAlertCircle } from "@/components/ui/Icons";
import { UNAVAILABLE_DIGEST } from "@/lib/api/errors";
import { pushToast } from "@/lib/toast";

const RETRY_MS = 3_000;

/**
 * Safety net for every Server Component read in this route group. Without
 * this boundary, an uncaught ApiError (a 404 on a deleted member, a 500, a
 * network blip) renders as Next's raw error overlay — indistinguishable from
 * a build failure to the viewer, and never reaches the toast bus, since
 * pushToast only fires once a client is listening.
 *
 * While the API is waking up it retries by itself: each failed attempt arrives
 * as a new error, which schedules the next one.
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const waiting = error.digest === UNAVAILABLE_DIGEST;

  // `reset` alone renders the same failed payload again.
  const retry = useCallback(() => {
    startTransition(() => {
      router.refresh();
      reset();
    });
  }, [router, reset]);

  useEffect(() => {
    if (!waiting) {
      pushToast({ message: error.message || "Ocurrió un error", type: "danger" });
      return;
    }
    const timer = setTimeout(retry, RETRY_MS);
    return () => clearTimeout(timer);
  }, [error, waiting, retry]);

  return (
    <div className="flex flex-col items-center gap-3 py-16 text-center">
      <span className="text-danger">
        <IconAlertCircle />
      </span>
      <p className="text-sm font-medium text-text-muted">
        {waiting
          ? "Conectando con el servidor. Puede tardar hasta un minuto."
          : "No se pudo cargar esta pantalla."}
      </p>
      <button
        onClick={retry}
        className="rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold"
      >
        Reintentar
      </button>
    </div>
  );
}

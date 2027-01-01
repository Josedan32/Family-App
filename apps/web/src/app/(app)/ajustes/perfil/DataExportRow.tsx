"use client";

import { useMutation } from "@tanstack/react-query";

import { IconDownload } from "@/components/ui/Icons";
import { downloadFile } from "@/lib/api/download";
import { ApiError, UNAVAILABLE } from "@/lib/api/errors";
import { pushToast } from "@/lib/toast";

export function DataExportRow() {
  const download = useMutation({
    mutationFn: () => downloadFile("/me/export", "orbit-mis-datos.xlsx"),
    // Without this, offline it would wait in silence instead of failing.
    networkMode: "always",
    onSuccess: () => pushToast({ message: "Tu archivo está listo", type: "success" }),
    onError: (error) =>
      pushToast({
        message: error instanceof ApiError ? error.message : UNAVAILABLE.title,
        type: "danger",
      }),
  });
  const busy = download.isPending;

  return (
    <button
      type="button"
      // Not `disabled`: that would drop the keyboard focus halfway.
      aria-disabled={busy}
      onClick={() => {
        if (!busy) download.mutate();
      }}
      className="hub-card flex min-h-[64px] w-full items-center gap-3 p-4 text-left active:bg-surface-sunken"
    >
      <IconDownload className="flex-none text-brand" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold">Descargar mis datos</span>
        <span className="text-xs text-text-muted" aria-live="polite">
          {busy ? "Preparando tu archivo…" : "Un Excel con lo tuyo y lo que compartes en el hogar"}
        </span>
      </span>
    </button>
  );
}

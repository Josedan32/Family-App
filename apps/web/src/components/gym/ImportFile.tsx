"use client";

import { useId } from "react";

import { IconArrowUp } from "@/components/ui/Icons";

export function ImportFile({ error, onFile }: { error: string | null; onFile: (file: File) => void }) {
  const id = useId();
  return (
    <div className="hub-card flex flex-col gap-4 p-4">
      <p className="text-sm text-text-muted">
        Exporta tu tabla de Notion como CSV. Usamos las columnas Día, Orden, Ejercicio, Series,
        Repeticiones Objetivo, RIR, Fallo Objetivo, Peso Arranque y Notas. Verás todo antes de
        guardar.
      </p>
      <div className="flex flex-col gap-1">
        {/* The whole box chooses the file; the input stays for the keyboard. */}
        <label
          htmlFor={id}
          className={`hub-press flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed p-6 text-center focus-within:border-brand ${
            error ? "border-danger" : "border-outline"
          }`}
        >
          <IconArrowUp aria-hidden="true" className="text-[1.75rem] text-brand" />
          <span className="text-base font-semibold">Archivo CSV</span>
          <span className="text-sm text-text-muted">Toca para elegirlo</span>
          <input
            id={id}
            type="file"
            accept=".csv,text/csv"
            aria-label="Archivo CSV"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(event) => {
              const file = event.target.files?.[0];
              // So choosing the same file again, once corrected, is a change too.
              event.target.value = "";
              if (file) onFile(file);
            }}
            className="sr-only"
          />
        </label>
        {error ? (
          <span id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
            {error}
          </span>
        ) : null}
      </div>
    </div>
  );
}

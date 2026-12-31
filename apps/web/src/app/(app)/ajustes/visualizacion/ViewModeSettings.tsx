"use client";

import { Segmented } from "@/components/ui/Segmented";
import { setViewMode, useViewMode, type ViewMode } from "@/lib/viewMode";

const OPTIONS: { value: ViewMode; label: string; description: string }[] = [
  {
    value: "cards",
    label: "Tarjetas",
    description: "Cada movimiento en su tarjeta. Cómodo en el celular.",
  },
  {
    value: "table",
    label: "Tablas",
    description: "Más movimientos a la vista, en filas y columnas. Toca una fila para ver el detalle.",
  },
];

export function ViewModeSettings() {
  const mode = useViewMode();

  return (
    <div className="flex flex-col items-start gap-2">
      <Segmented compact label="Cómo ver las listas" options={OPTIONS} value={mode} onChange={setViewMode} />
      <p className="text-sm text-text-muted">
        {OPTIONS.find((option) => option.value === mode)?.description}
      </p>
    </div>
  );
}

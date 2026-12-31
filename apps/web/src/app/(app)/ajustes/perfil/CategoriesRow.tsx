"use client";

import { useState } from "react";

import { CategoryManager } from "@/components/finance/CategoryManager";
import { IconChevronRight, IconTag } from "@/components/ui/Icons";
import { Sheet } from "@/components/ui/Sheet";

/** Opens in place: the categories have no address of their own. */
export function CategoriesRow() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="hub-card flex min-h-[64px] w-full items-center gap-3 p-4 text-left active:bg-surface-sunken"
      >
        <IconTag className="flex-none text-brand" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold">Categorías</span>
          <span className="text-xs text-text-muted">Gastos e ingresos del hogar</span>
        </span>
        <IconChevronRight className="flex-none text-text-muted" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Categorías">
        <CategoryManager />
      </Sheet>
    </>
  );
}

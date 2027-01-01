"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { IconPlus } from "@/components/ui/Icons";
import { clientFetch } from "@/lib/api/client";

import { Chip } from "./Chip";
import { refreshMoney, useSubcategories, type Subcategory } from "./usePlan";

/** A name for a new one. Not a <form>: it is always inside another. */
export function NewSubcategory({
  categoryId,
  categoryName,
  onDone,
}: {
  categoryId: string;
  categoryName: string;
  onDone: (created: Subcategory | null) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () =>
      clientFetch<Subcategory>("/me/hub/plan/subcategories", {
        method: "POST",
        body: JSON.stringify({ category_id: categoryId, name: name.trim() }),
      }),
    onSuccess: (created) => {
      refreshMoney(queryClient);
      onDone(created);
    },
  });
  const submit = () => {
    if (name.trim() && !create.isPending) create.mutate();
  };
  return (
    <div className="flex w-full gap-2">
      <input
        autoFocus
        aria-label={`Nueva subcategoría de ${categoryName}`}
        placeholder="Nombre"
        maxLength={40}
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
          }
          if (event.key === "Escape") {
            event.stopPropagation();
            onDone(null);
          }
        }}
        className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-outline bg-surface px-3 text-base"
      />
      <button
        type="button"
        disabled={!name.trim() || create.isPending}
        onClick={submit}
        className="hub-press min-h-[44px] rounded-xl bg-brand-tint px-4 text-sm font-semibold text-brand disabled:opacity-50"
      >
        Crear
      </button>
    </div>
  );
}

/** The member's own split of a category. Touching the chosen one takes it off. */
export function SubcategoryPicker({
  categoryId,
  categoryName,
  value,
  onChange,
}: {
  categoryId: string;
  categoryName: string;
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const subcategories = useSubcategories();
  const [adding, setAdding] = useState(false);
  const own = (subcategories.data ?? []).filter((s) => s.category_id === categoryId);
  return (
    <div role="group" aria-label="Subcategoría" className="flex flex-col gap-2">
      <span className="text-sm font-medium text-text-muted">Subcategoría (opcional)</span>
      <div className="flex flex-wrap gap-2">
        {own.map(({ id, name }) => (
          <Chip key={id} pressed={value === id} onClick={() => onChange(value === id ? null : id)}>
            {name}
          </Chip>
        ))}
        {adding ? (
          <NewSubcategory
            categoryId={categoryId}
            categoryName={categoryName}
            onDone={(created) => {
              setAdding(false);
              if (created) onChange(created.id);
            }}
          />
        ) : (
          <Chip dashed onClick={() => setAdding(true)}>
            <IconPlus />
            Nueva
          </Chip>
        )}
      </div>
    </div>
  );
}

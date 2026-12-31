"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { IconChevronLeft, IconPencil, IconPlus } from "@/components/ui/Icons";
import { Input } from "@/components/ui/Input";
import { LoadError } from "@/components/ui/LoadError";
import { Segmented } from "@/components/ui/Segmented";
import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { pushToast } from "@/lib/toast";

import { IconPicker } from "./IconPicker";
import { useAllCategories, type ManagedCategory } from "./useCategories";

const KINDS = [
  { value: "expense", label: "Gasto" },
  { value: "income", label: "Ingreso" },
] as const;
type Kind = (typeof KINDS)[number]["value"];

/** `null` is a category not created yet. */
function CategoryForm({
  category,
  kind,
  onDone,
}: {
  category: ManagedCategory | null;
  kind: Kind;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(category?.name ?? "");
  const [icon, setIcon] = useState(category?.icon ?? null);
  // The API mirrors records into seeded categories by name: renaming one breaks that.
  const fixedName = category?.is_system === true;

  const save = useMutation({
    mutationFn: () => {
      const named = fixedName ? {} : { name: name.trim() };
      return category
        ? clientFetch(
            `/categories/${category.id}`,
            { method: "PATCH", body: JSON.stringify({ ...named, icon }) },
            { quietOn: ["duplicate_category"] },
          )
        : clientFetch(
            "/categories",
            { method: "POST", body: JSON.stringify({ kind, name: name.trim(), icon }) },
            { quietOn: ["duplicate_category"] },
          );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
      await queryClient.invalidateQueries({ queryKey: ["personal-finance"] });
      pushToast({ message: category ? "Categoría guardada" : "Categoría creada", type: "success" });
      onDone();
    },
  });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) save.mutate();
      }}
    >
      <Input
        label="Nombre"
        required
        maxLength={60}
        value={name}
        disabled={fixedName}
        helperText={fixedName ? "Las categorías de fábrica solo cambian de ícono." : undefined}
        onChange={(event) => setName(event.target.value)}
      />
      <IconPicker value={icon} onChange={setIcon} />
      {save.isError ? (
        <p role="alert" className="text-sm text-danger">
          {save.error instanceof ApiError ? save.error.message : "No se pudo guardar."}
        </p>
      ) : null}
      <Button type="submit" disabled={save.isPending || !name.trim()}>
        {save.isPending ? "Guardando…" : "Guardar categoría"}
      </Button>
    </form>
  );
}

/** Lists the household's categories and edits one of them in place. */
export function CategoryManager({
  initialKind = "expense",
  onBack,
}: {
  initialKind?: Kind;
  /** Present when it took the place of something else, such as a form. */
  onBack?: () => void;
}) {
  const categories = useAllCategories();
  const [kind, setKind] = useState<Kind>(initialKind);
  const [editing, setEditing] = useState<ManagedCategory | "new" | null>(null);
  const back = editing ? () => setEditing(null) : onBack;

  const backButton = back ? (
    <button
      type="button"
      onClick={back}
      className="hub-press flex min-h-[44px] items-center gap-1 self-start text-sm font-semibold text-brand"
    >
      <IconChevronLeft />
      Volver
    </button>
  ) : null;

  if (editing) {
    return (
      <div className="flex flex-col gap-3 pb-2">
        {backButton}
        <CategoryForm
          category={editing === "new" ? null : editing}
          kind={kind}
          onDone={() => setEditing(null)}
        />
      </div>
    );
  }

  const listed = (categories.data ?? []).filter(
    (c) => c.kind === kind && !c.is_reserved && !c.is_contribution_category,
  );
  return (
    <div className="flex flex-col gap-3 pb-2">
      {backButton}
      <Segmented label="Tipo de categoría" options={KINDS} value={kind} onChange={setKind} />
      <p className="text-xs text-text-muted">Las categorías las comparte todo el hogar.</p>
      {categories.isPending ? (
        <div className="h-40 animate-pulse rounded-xl bg-surface-sunken" />
      ) : !categories.data ? (
        <LoadError onRetry={() => void categories.refetch()} />
      ) : (
        <ul aria-label="Categorías" className="flex flex-col">
          {listed.map((category) => (
            <li key={category.id}>
              <button
                type="button"
                onClick={() => setEditing(category)}
                className="hub-row hub-press flex min-h-[48px] w-full items-center gap-3 rounded-xl px-2 text-left"
              >
                <CategoryIcon
                  id={category.id}
                  name={category.name}
                  className="flex-none text-[1.375rem] text-text-muted"
                />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{category.name}</span>
                <span className="sr-only">Editar</span>
                <IconPencil className="flex-none text-text-muted" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Button type="button" variant="secondary" onClick={() => setEditing("new")}>
        <span className="flex items-center justify-center gap-2">
          <IconPlus />
          Nueva categoría
        </span>
      </Button>
    </div>
  );
}

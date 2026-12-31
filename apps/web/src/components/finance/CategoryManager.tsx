"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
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
  { value: "expense", label: "Gastos" },
  { value: "income", label: "Ingresos" },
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
  const [checked, setChecked] = useState(false);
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
      // Movements and budgets show the name too.
      await queryClient.invalidateQueries();
      pushToast({ message: category ? "Categoría guardada" : "Categoría creada", type: "success" });
      onDone();
    },
  });
  const archive = useMutation({
    mutationFn: () => clientFetch(`/categories/${category?.id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      pushToast({ message: "Categoría archivada", type: "success" });
      onDone();
    },
  });
  const pending = save.isPending || archive.isPending;
  const failure = save.error ?? archive.error;

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setChecked(true);
        if (name.trim() && !pending) save.mutate();
      }}
    >
      <Input
        label="Nombre"
        required
        maxLength={60}
        value={name}
        disabled={fixedName}
        error={checked && !name.trim() ? "Escribe un nombre" : undefined}
        helperText={fixedName ? "De las categorías de la aplicación solo cambia el ícono." : undefined}
        onChange={(event) => setName(event.target.value)}
      />
      <IconPicker value={icon} onChange={setIcon} />
      {failure ? (
        <p role="alert" className="text-sm text-danger">
          {failure instanceof ApiError ? failure.message : "No se pudo guardar."}
        </p>
      ) : null}
      <Button type="submit" disabled={pending}>
        {save.isPending ? "Guardando…" : "Guardar categoría"}
      </Button>
      {category && !category.is_system ? (
        <ConfirmButton
          label="Archivar"
          pendingLabel={archive.isPending ? "Archivando…" : undefined}
          question={`¿Archivar ${category.name}? Los movimientos anteriores la conservan.`}
          confirmLabel="Sí, archivar"
          pending={pending}
          onConfirm={() => archive.mutate()}
        />
      ) : null}
    </form>
  );
}

const ROW = "flex min-h-[48px] w-full items-center gap-3 rounded-xl px-2";

function CategoryName({ category }: { category: ManagedCategory }) {
  return (
    <>
      <CategoryIcon
        id={category.id}
        name={category.name}
        className="flex-none text-[1.375rem] text-text-muted"
      />
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{category.name}</span>
    </>
  );
}

/**
 * Lists the household's categories and edits one of them in place. Everyone
 * but a guest creates; only an administrator changes what already exists.
 */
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
  const household = useQuery({
    queryKey: ["household", "role"],
    queryFn: () => clientFetch<{ my_role: string }>("/households/current"),
  });
  const role = household.data?.my_role;
  const list = useRef<HTMLDivElement>(null);
  const returnTo = useRef<string | null>(null);

  // The row that opened the form only exists again once the form is closed.
  useEffect(() => {
    if (editing !== null || returnTo.current === null) return;
    const row = list.current?.querySelector<HTMLElement>(`[data-row="${returnTo.current}"]`);
    (row ?? list.current)?.focus();
    returnTo.current = null;
  }, [editing]);

  const edit = (target: ManagedCategory | "new") => {
    returnTo.current = target === "new" ? "new" : target.id;
    setEditing(target);
  };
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
    <div ref={list} tabIndex={-1} className="flex flex-col gap-3 pb-2 outline-none">
      {backButton}
      <Segmented label="Tipo de categoría" options={KINDS} value={kind} onChange={setKind} />
      <p className="text-xs text-text-muted">
        Las categorías las comparte todo el hogar.
        {role && role !== "admin" ? " Solo un administrador puede cambiarlas." : null}
      </p>
      {categories.isPending ? (
        <div className="h-40 animate-pulse rounded-xl bg-surface-sunken" />
      ) : !categories.data ? (
        <LoadError onRetry={() => void categories.refetch()} />
      ) : (
        <ul aria-label="Categorías" className="flex flex-col">
          {listed.map((category) => (
            <li key={category.id}>
              {role === "admin" ? (
                <button
                  type="button"
                  data-row={category.id}
                  aria-label={`Editar ${category.name}`}
                  onClick={() => edit(category)}
                  className={`hub-row hub-press text-left ${ROW}`}
                >
                  <CategoryName category={category} />
                  <IconPencil className="flex-none text-text-muted" />
                </button>
              ) : (
                <div className={ROW}>
                  <CategoryName category={category} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {role && role !== "guest" ? (
        <Button type="button" variant="secondary" data-row="new" onClick={() => edit("new")}>
          <span className="flex items-center justify-center gap-2">
            <IconPlus />
            Nueva categoría
          </span>
        </Button>
      ) : null}
    </div>
  );
}

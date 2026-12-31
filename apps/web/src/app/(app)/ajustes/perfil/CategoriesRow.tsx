"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { IconChevronRight, IconTag } from "@/components/ui/Icons";
import { Input } from "@/components/ui/Input";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet } from "@/components/ui/Sheet";
import { clientFetch } from "@/lib/api/client";
import { pushToast } from "@/lib/toast";

const KINDS = [
  { value: "expense", label: "Gastos" },
  { value: "income", label: "Ingresos" },
] as const;
type Kind = (typeof KINDS)[number]["value"];

const MAX_NAME = 60;
/** Said beside the field, so no toast repeats it. */
const SAID_INLINE = { quietOn: ["duplicate_category"] };

interface Category {
  id: string;
  name: string;
  is_system: boolean;
}

function CreateCategory({ kind }: { kind: Kind }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();

  const create = useMutation({
    mutationFn: () =>
      clientFetch(
        "/categories",
        { method: "POST", body: JSON.stringify({ kind, name: name.trim() }) },
        SAID_INLINE,
      ),
    onSuccess: () => {
      pushToast({ message: "Categoría creada", type: "success" });
      setName("");
      return queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (failure) => setError(failure.message),
  });

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        setError(name.trim() ? undefined : "Escribe un nombre");
        if (name.trim()) create.mutate();
      }}
    >
      <Input
        label={`Nueva categoría de ${kind === "expense" ? "gastos" : "ingresos"}`}
        maxLength={MAX_NAME}
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={error}
      />
      <Button type="submit" disabled={create.isPending}>
        {create.isPending ? "Creando…" : "Crear"}
      </Button>
    </form>
  );
}

function EditCategory({
  category,
  onClose,
  onArchived,
}: {
  category: Category;
  onClose: () => void;
  onArchived: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(category.name);
  const [error, setError] = useState<string>();
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => form.current?.querySelector("input")?.focus(), []);

  const path = `/categories/${category.id}`;
  const onError = (failure: Error) => setError(failure.message);
  const rename = useMutation({
    mutationFn: () =>
      clientFetch(
        path,
        { method: "PATCH", body: JSON.stringify({ name: name.trim() }) },
        SAID_INLINE,
      ),
    onSuccess: async () => {
      pushToast({ message: "Categoría actualizada", type: "success" });
      // Movements and budgets show the name too.
      await queryClient.invalidateQueries();
      onClose();
    },
    onError,
  });
  const archive = useMutation({
    mutationFn: () => clientFetch(path, { method: "DELETE" }),
    onSuccess: async () => {
      pushToast({ message: "Categoría archivada", type: "success" });
      await queryClient.invalidateQueries();
      onArchived();
    },
    onError,
  });
  const pending = rename.isPending || archive.isPending;

  return (
    <div className="flex w-full flex-col gap-2 py-2">
      <form
        ref={form}
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setError(name.trim() ? undefined : "Escribe un nombre");
          if (name.trim()) rename.mutate();
        }}
      >
        <Input
          label="Nombre de la categoría"
          maxLength={MAX_NAME}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={error}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={pending}>
            {rename.isPending ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </form>
      <ConfirmButton
        label="Archivar"
        pendingLabel="Archivando…"
        question={`¿Archivar ${category.name}? Los movimientos anteriores la conservan.`}
        confirmLabel="Sí, archivar"
        pending={pending}
        onConfirm={() => archive.mutate()}
      />
    </div>
  );
}

function CategoryName({ name }: { name: string }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3">
      <CategoryIcon name={name} className="flex-none text-text-muted" />
      <span className="min-w-0 break-words">{name}</span>
    </span>
  );
}

function Categories() {
  const [kind, setKind] = useState<Kind>("expense");
  const [editing, setEditing] = useState<string | null>(null);
  const ownHeading = useRef<HTMLHeadingElement>(null);
  const rows = useRef(new Map<string, HTMLLIElement | null>());
  const returnTo = useRef<string | null>(null);

  const household = useQuery({
    queryKey: ["household", "role"],
    queryFn: () => clientFetch<{ my_role: string }>("/households/current"),
  });
  const categories = useQuery({
    queryKey: ["categories", kind],
    queryFn: () => clientFetch<Category[]>(`/categories?kind=${kind}`),
  });

  // The button that opened the form only exists again once it is closed.
  useEffect(() => {
    if (editing !== null || returnTo.current === null) return;
    rows.current.get(returnTo.current)?.querySelector("button")?.focus();
    returnTo.current = null;
  }, [editing]);

  const role = household.data?.my_role;
  const own = categories.data?.filter((category) => !category.is_system) ?? [];
  const system = categories.data?.filter((category) => category.is_system) ?? [];
  const failed = household.isError || categories.isError;

  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label="Tipo de categoría"
        options={KINDS}
        value={kind}
        onChange={(next) => {
          setKind(next);
          setEditing(null);
        }}
      />
      {role && role !== "guest" ? <CreateCategory key={kind} kind={kind} /> : null}
      {failed ? (
        <div className="flex flex-col gap-2">
          <p role="alert" className="text-sm text-danger">
            No pudimos cargar las categorías
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              void household.refetch();
              void categories.refetch();
            }}
          >
            Reintentar
          </Button>
        </div>
      ) : null}
      {categories.isPending ? <p className="text-sm text-text-muted">Cargando…</p> : null}
      {categories.data ? (
        <>
          <section className="flex flex-col gap-1">
            <h3 ref={ownHeading} tabIndex={-1} className="font-semibold">
              Del hogar
            </h3>
            {own.length === 0 ? (
              <p className="text-sm text-text-muted">El hogar no ha creado ninguna.</p>
            ) : (
              <ul className="divide-y divide-border">
                {own.map((category) => (
                  <li
                    key={category.id}
                    ref={(element) => {
                      rows.current.set(category.id, element);
                    }}
                    className="flex min-h-[52px] items-center gap-2 py-1"
                  >
                    {editing === category.id ? (
                      <EditCategory
                        category={category}
                        onClose={() => {
                          returnTo.current = category.id;
                          setEditing(null);
                        }}
                        onArchived={() => {
                          setEditing(null);
                          ownHeading.current?.focus();
                        }}
                      />
                    ) : (
                      <>
                        <CategoryName name={category.name} />
                        {role === "admin" ? (
                          <Button
                            variant="secondary"
                            aria-label={`Editar ${category.name}`}
                            onClick={() => setEditing(category.id)}
                          >
                            Editar
                          </Button>
                        ) : null}
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="flex flex-col gap-1">
            <h3 className="font-semibold">De la aplicación</h3>
            <p className="text-sm text-text-muted">No se pueden cambiar.</p>
            <ul className="divide-y divide-border">
              {system.map((category) => (
                <li key={category.id} className="flex min-h-[44px] items-center py-1">
                  <CategoryName name={category.name} />
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : null}
    </div>
  );
}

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
        <Categories />
      </Sheet>
    </>
  );
}

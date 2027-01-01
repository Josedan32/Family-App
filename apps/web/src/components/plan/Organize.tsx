"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { CategoryManager } from "@/components/finance/CategoryManager";
import { useAllCategories, type ManagedCategory } from "@/components/finance/useCategories";
import { Button } from "@/components/ui/Button";
import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { IconArrowUp, IconClose, IconPlus } from "@/components/ui/Icons";
import { Input } from "@/components/ui/Input";
import { LoadError } from "@/components/ui/LoadError";
import { Segmented } from "@/components/ui/Segmented";
import { clientFetch } from "@/lib/api/client";
import { pushToast } from "@/lib/toast";

import { Chip } from "./Chip";
import { KIND_LABEL } from "./planText";
import { NewSubcategory } from "./SubcategoryPicker";
import { refreshMoney, useSubcategories, type PlanSection, type SectionKind, type Subcategory } from "./usePlan";

interface Draft {
  key: string;
  id: string | null;
  name: string;
  kind: SectionKind;
}

const NEW_KINDS: SectionKind[] = ["income", "bill", "spend", "save"];
const ICON_BUTTON =
  "hub-press flex h-11 w-11 flex-none items-center justify-center rounded-xl text-lg text-text-muted disabled:opacity-30";

function Sections({ sections, onDone }: { sections: PlanSection[]; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    sections.map(({ id, name, kind }) => ({ key: id, id, name, kind })),
  );
  const [newKind, setNewKind] = useState<SectionKind>("spend");
  const [newName, setNewName] = useState("");
  const [nameMissing, setNameMissing] = useState(false);
  const [checked, setChecked] = useState(false);

  const save = useMutation({
    mutationFn: () =>
      clientFetch("/me/hub/plan/sections", {
        method: "PUT",
        body: JSON.stringify({
          sections: drafts.map(({ id, name, kind }) => ({ id, name: name.trim(), kind })),
        }),
      }),
    onSuccess: () => {
      refreshMoney(queryClient);
      pushToast({ message: "Secciones guardadas", type: "success" });
      onDone();
    },
  });

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setChecked(true);
        if (drafts.every(({ name }) => name.trim()) && !save.isPending) save.mutate();
      }}
    >
      <p className="text-sm text-text-muted">Ponles tu nombre y tu orden. Solo tú las ves.</p>
      <ul className="hub-card px-4">
        {drafts.map(({ key, name, kind }, index) => (
          <li key={key} className="flex items-center gap-1 border-t border-border py-2 first:border-0">
            <div className="min-w-0 flex-1">
              <input
                aria-label={`Nombre de la sección ${index + 1}`}
                maxLength={40}
                value={name}
                aria-invalid={(checked && !name.trim()) || undefined}
                onChange={(event) =>
                  setDrafts(drafts.map((d) => (d.key === key ? { ...d, name: event.target.value } : d)))
                }
                className={`min-h-[44px] w-full rounded-xl border bg-surface px-3 text-base ${
                  checked && !name.trim() ? "border-danger" : "border-outline"
                }`}
              />
              <span className="text-xs text-text-muted">{KIND_LABEL[kind]}</span>
            </div>
            {/* The plan needs one of each kind. */}
            {drafts.filter((d) => d.kind === kind).length > 1 ? (
              <button
                type="button"
                aria-label={`Quitar ${name}`}
                onClick={() => setDrafts(drafts.filter((d) => d.key !== key))}
                className={ICON_BUTTON}
              >
                <IconClose />
              </button>
            ) : null}
            <button
              type="button"
              aria-label={`Subir ${name}`}
              disabled={index === 0}
              onClick={() =>
                setDrafts([
                  ...drafts.slice(0, index - 1), drafts[index], drafts[index - 1],
                  ...drafts.slice(index + 1),
                ])
              }
              className={ICON_BUTTON}
            >
              <IconArrowUp />
            </button>
          </li>
        ))}
      </ul>
      <section aria-label="Nueva sección" className="hub-card flex flex-col gap-3 p-4">
        <h3 className="text-base font-semibold">Nueva sección</h3>
        <Input
          label="Nombre"
          placeholder="Mascotas, negocio…"
          maxLength={40}
          value={newName}
          error={nameMissing && !newName.trim() ? "Ponle un nombre" : undefined}
          onChange={(event) => setNewName(event.target.value)}
        />
        <div role="group" aria-label="Qué va adentro" className="flex flex-col gap-2">
          <span className="text-sm font-medium text-text-muted">Qué va adentro</span>
          <div className="flex flex-wrap gap-2">
            {NEW_KINDS.map((kind) => (
              <Chip key={kind} pressed={kind === newKind} onClick={() => setNewKind(kind)}>
                {KIND_LABEL[kind]}
              </Chip>
            ))}
          </div>
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setNameMissing(!newName.trim());
            if (!newName.trim()) return;
            setDrafts([
              ...drafts,
              { key: `new-${drafts.length}-${newName}`, id: null, name: newName.trim(), kind: newKind },
            ]);
            setNewName("");
          }}
        >
          Agregar sección
        </Button>
      </section>
      {save.isError ? (
        <p role="alert" className="text-sm text-danger">
          {save.error.message}
        </p>
      ) : null}
      <div className="sticky -bottom-4 z-10 -mx-4 flex flex-col border-t border-border bg-bg px-4 py-3">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Guardando…" : "Guardar secciones"}
        </Button>
      </div>
    </form>
  );
}

function EditSubcategory({ subcategory, onDone }: { subcategory: Subcategory; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(subcategory.name);
  const path = `/me/hub/plan/subcategories/${subcategory.id}`;
  const change = useMutation({
    mutationFn: (remove: boolean) =>
      remove
        ? clientFetch(path, { method: "DELETE" })
        : clientFetch(path, { method: "PATCH", body: JSON.stringify({ name: name.trim() }) }),
    onSuccess: () => {
      refreshMoney(queryClient);
      onDone();
    },
  });
  return (
    <form
      className="flex w-full flex-col gap-2 rounded-xl border border-border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() && !change.isPending) change.mutate(false);
      }}
    >
      <Input
        autoFocus
        label="Nombre de la subcategoría"
        maxLength={40}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <div className="flex gap-2 *:flex-1">
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={!name.trim() || change.isPending}>
          Guardar
        </Button>
      </div>
      <ConfirmButton
        quiet
        label="Eliminar subcategoría"
        question="¿Eliminarla? Los movimientos conservan su categoría."
        confirmLabel="Sí, eliminar"
        pending={change.isPending}
        onConfirm={() => change.mutate(true)}
      />
    </form>
  );
}

function CategoryBlock({ category, own }: { category: ManagedCategory; own: Subcategory[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const editing = own.find(({ id }) => id === open);
  return (
    <li className="border-t border-border py-3 first:border-0">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <CategoryIcon id={category.id} name={category.name} className="flex-none text-[1.375rem] text-text-muted" />
        {category.name}
      </h3>
      <div className="flex flex-wrap gap-2">
        {own.map(({ id, name }) => (
          <Chip key={id} label={`Editar ${name}`} onClick={() => setOpen(id)}>
            {name}
          </Chip>
        ))}
        {open === "new" ? (
          <NewSubcategory
            categoryId={category.id}
            categoryName={category.name}
            onDone={() => setOpen(null)}
          />
        ) : (
          <Chip dashed label={`Agregar subcategoría a ${category.name}`} onClick={() => setOpen("new")}>
            <IconPlus />
            Subcategoría
          </Chip>
        )}
        {editing ? (
          <EditSubcategory key={editing.id} subcategory={editing} onDone={() => setOpen(null)} />
        ) : null}
      </div>
    </li>
  );
}

function Categories() {
  const [managing, setManaging] = useState(false);
  const categories = useAllCategories();
  const subcategories = useSubcategories();
  if (managing) return <CategoryManager onBack={() => setManaging(false)} />;
  if (categories.isError || subcategories.isError) {
    return (
      <LoadError
        onRetry={() => {
          void categories.refetch();
          void subcategories.refetch();
        }}
      />
    );
  }
  if (!categories.data || !subcategories.data) {
    return <div className="h-60 animate-pulse rounded-xl bg-surface-sunken" />;
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-muted">
        Las categorías son del hogar. Tus subcategorías son solo tuyas: nadie más ve sus nombres.
      </p>
      <Button type="button" variant="secondary" onClick={() => setManaging(true)}>
        Crear o editar categorías
      </Button>
      <ul aria-label="Categorías" className="hub-card px-4">
        {categories.data
          .filter((c) => c.kind === "expense" && !c.is_reserved && !c.is_contribution_category)
          .map((category) => (
            <CategoryBlock
              key={category.id}
              category={category}
              own={subcategories.data.filter((s) => s.category_id === category.id)}
            />
          ))}
      </ul>
    </div>
  );
}

const TABS = [
  { value: "sections", label: "Secciones" },
  { value: "categories", label: "Categorías" },
] as const;

export function Organize({ sections, onDone }: { sections: PlanSection[]; onDone: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["value"]>("sections");
  // Without a plan there are no sections yet.
  if (sections.length === 0) return <Categories />;
  return (
    <div className="flex flex-col gap-4">
      <Segmented label="Qué organizar" options={TABS} value={tab} onChange={setTab} />
      {tab === "sections" ? <Sections sections={sections} onDone={onDone} /> : <Categories />}
    </div>
  );
}

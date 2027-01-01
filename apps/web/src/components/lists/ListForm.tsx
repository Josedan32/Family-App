"use client";

import { useId, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { KINDS, LIST_ICONS, listIcon, type ListKind, type MemberList } from "@/lib/lists";

const KIND_OPTIONS = Object.entries(KINDS) as [ListKind, (typeof KINDS)[ListKind]][];

/** Makes a list, or changes the name and the icon of one. */
export function ListForm({
  list,
  onSave,
  onRemove,
}: {
  list?: MemberList;
  /** Rejects when it was not saved. */
  onSave: (fields: { name: string; kind: ListKind; icon: string }) => Promise<unknown>;
  onRemove?: () => void;
}) {
  const group = useId();
  const [name, setName] = useState(list?.name ?? "");
  const [kind, setKind] = useState<ListKind>(list?.kind ?? "buy");
  /** Null until it is chosen: it goes along with the kind. */
  const [chosen, setChosen] = useState<string | null>(list?.icon ?? null);
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const icon = chosen ?? KINDS[kind].icon;

  return (
    <form
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        setChecked(true);
        if (saving || !name.trim()) return;
        setSaving(true);
        await onSave({ name: name.trim(), kind, icon }).catch(() => setSaving(false));
      }}
      className="flex flex-col gap-4"
    >
      <Input
        label="Nombre"
        placeholder="Por ejemplo, Juegos"
        maxLength={60}
        autoComplete="off"
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={checked && !name.trim() ? "Ponle un nombre" : undefined}
      />
      {list ? null : (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-text-muted">Para qué es</legend>
          {KIND_OPTIONS.map(([value, { label, about, icon: key }]) => {
            const Icon = listIcon(key);
            return (
              <label
                key={value}
                className="hub-press flex items-center gap-3 rounded-[14px] border border-border bg-surface px-3 py-2.5 has-[:checked]:outline has-[:checked]:outline-2 has-[:checked]:-outline-offset-1 has-[:checked]:outline-brand has-[:focus-visible]:outline-offset-2"
              >
                <input
                  type="radio"
                  name={`${group}-kind`}
                  checked={value === kind}
                  onChange={() => setKind(value)}
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-brand-tint text-[1.375rem] text-brand"
                >
                  <Icon />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{label}</span>
                  <span className="block text-xs text-text-muted">{about}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-text-muted">Icono</legend>
        <div className="grid grid-cols-6 gap-2">
          {Object.entries(LIST_ICONS).map(([key, { label, Icon }]) => (
            <label
              key={key}
              className="hub-press flex min-h-12 items-center justify-center rounded-xl border border-border bg-surface text-[1.375rem] text-text-muted has-[:checked]:border-brand has-[:checked]:bg-brand has-[:checked]:text-brand-contrast has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand"
            >
              <input
                type="radio"
                name={`${group}-icon`}
                aria-label={label}
                checked={key === icon}
                onChange={() => setChosen(key)}
                className="sr-only"
              />
              <Icon />
            </label>
          ))}
        </div>
      </fieldset>
      <div className="sticky -bottom-4 z-10 -mx-4 flex gap-2 border-t border-border bg-bg px-4 py-3">
        {onRemove ? (
          <Button
            type="button"
            variant="secondary"
            onClick={onRemove}
            className="hub-press flex-none !rounded-xl !text-danger"
          >
            Borrar lista
          </Button>
        ) : null}
        <Button type="submit" disabled={saving} className="hub-press flex-1 !rounded-xl">
          {saving ? "Guardando…" : list ? "Guardar" : "Crear lista"}
        </Button>
      </div>
    </form>
  );
}

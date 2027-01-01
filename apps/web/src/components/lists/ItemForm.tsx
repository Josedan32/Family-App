"use client";

import { useId, useState } from "react";

import { Chip } from "@/components/plan/Chip";
import { Button } from "@/components/ui/Button";
import { IconArrowUpRight } from "@/components/ui/Icons";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Segmented } from "@/components/ui/Segmented";
import {
  groupsOf, isDone, NAME_MAX, PRIORITIES, webLink, type ListItem, type MemberList,
} from "@/lib/lists";

const STATUSES = [
  { value: "todo", label: "Pendiente" },
  { value: "doing", label: "En curso" },
  { value: "done", label: "Terminado" },
] as const;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span aria-hidden="true" className="text-sm font-medium text-text-muted">{label}</span>
      {children}
    </div>
  );
}

export function ItemForm({
  list,
  item,
  onSave,
  onRemove,
  onSpend,
}: {
  list: MemberList;
  item: ListItem;
  /** Only what changed. Rejects when it was not saved. */
  onSave: (fields: Partial<ListItem>) => Promise<unknown>;
  onRemove: () => void;
  /** Left out when its expense cannot be recorded. */
  onSpend?: () => void;
}) {
  const noteId = useId();
  const [name, setName] = useState(item.name);
  const [status, setStatus] = useState(item.status);
  const [price, setPrice] = useState(item.price_minor ?? 0);
  const [group, setGroup] = useState(item.group_name ?? "");
  const [priority, setPriority] = useState<NonNullable<ListItem["priority"]> | "none">(
    item.priority ?? "none",
  );
  const [url, setUrl] = useState(item.url ?? "");
  const [note, setNote] = useState(item.note ?? "");
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);

  const buy = list.kind === "buy";
  const link = webLink(url);
  const tooMuch = !Number.isSafeInteger(price);
  const groups = groupsOf(list);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (saving || !name.trim() || link === undefined || tooMuch) return;
    const now: Partial<ListItem> = {
      name: name.trim(),
      note: note.trim() || null,
      ...(list.kind === "plain" ? {} : { group_name: group.trim() || null, url: link }),
      ...(list.kind === "watch" ? { status } : {}),
      ...(buy
        ? { price_minor: price || null, priority: priority === "none" ? null : priority }
        : {}),
    };
    const changed = Object.entries(now).filter(
      ([field, value]) => value !== item[field as keyof ListItem],
    );
    setSaving(true);
    // It stays open if it was not saved, with everything that was typed.
    await onSave(Object.fromEntries(changed)).catch(() => setSaving(false));
  }

  return (
    <form noValidate onSubmit={save} className="flex flex-col gap-4">
      <Input
        label="Nombre"
        maxLength={NAME_MAX}
        autoComplete="off"
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={checked && !name.trim() ? "Ponle un nombre" : undefined}
      />
      {list.kind === "watch" ? (
        <Field label="Cómo va">
          <Segmented label="Cómo va" options={STATUSES} value={status} onChange={setStatus} />
        </Field>
      ) : null}
      {buy ? (
        <MoneyInput
          label="Precio aproximado (opcional)"
          currency={list.currency}
          value={price}
          onChange={setPrice}
          error={tooMuch ? "Es demasiado grande" : undefined}
        />
      ) : null}
      {list.kind === "plain" ? null : (
        <div className="flex flex-col gap-2">
          <Input
            label="Grupo (opcional)"
            maxLength={60}
            autoComplete="off"
            value={group}
            onChange={(event) => setGroup(event.target.value)}
          />
          {groups.length ? (
            <div role="group" aria-label="Grupos de esta lista" className="flex flex-wrap gap-2">
              {groups.map((one) => (
                <Chip
                  key={one}
                  pressed={one === group.trim()}
                  onClick={() => setGroup(one === group.trim() ? "" : one)}
                >
                  {one}
                </Chip>
              ))}
            </div>
          ) : null}
        </div>
      )}
      {buy ? (
        <Field label="Prioridad">
          <Segmented label="Prioridad" options={PRIORITIES} value={priority} onChange={setPriority} />
        </Field>
      ) : null}
      {list.kind === "plain" ? null : (
        <div className="flex flex-col items-start gap-1 [&>div]:w-full">
          <Input
            label="Enlace (opcional)"
            type="url"
            inputMode="url"
            autoCapitalize="none"
            autoComplete="off"
            maxLength={1900}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            error={checked && link === undefined ? "Ese enlace no está completo" : undefined}
          />
          {link ? (
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className="hub-press flex min-h-11 items-center gap-1.5 font-semibold text-brand"
            >
              Abrir enlace
              <IconArrowUpRight />
            </a>
          ) : null}
        </div>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor={noteId} className="text-sm font-medium text-text-muted">
          Nota (opcional)
        </label>
        <textarea
          id={noteId}
          rows={2}
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          className="field-sizing-content max-h-48 min-h-[4.5rem] rounded-xl border border-outline bg-surface px-3.5 py-3 text-base"
        />
      </div>
      {onSpend && isDone(item) ? (
        <Button type="button" variant="secondary" onClick={onSpend} className="hub-press !rounded-xl">
          Registrar gasto
        </Button>
      ) : null}
      <div className="sticky -bottom-4 z-10 -mx-4 flex gap-2 border-t border-border bg-bg px-4 py-3">
        <Button
          type="button"
          variant="secondary"
          onClick={onRemove}
          className="hub-press flex-none !rounded-xl !text-danger"
        >
          Quitar
        </Button>
        <Button type="submit" disabled={saving} className="hub-press flex-1 !rounded-xl">
          {saving ? "Guardando…" : "Guardar"}
        </Button>
      </div>
    </form>
  );
}

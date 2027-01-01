"use client";

import { useId, useState } from "react";

import { Button } from "@/components/ui/Button";
import { FilterChip } from "@/components/ui/filters";
import { Input } from "@/components/ui/Input";
import type { NoteDraft } from "@/lib/notes/draft";
import {
  AREA_ICONS, excerptOf, FIRST_ICON, groupsOf, inArea, NO_AREA, noteName, whenLabel,
  type Area, type NoteRow, type Place,
} from "@/lib/notes/notes";

const FOOT = "sticky -bottom-4 z-10 -mx-4 flex gap-2 border-t border-border bg-bg px-4 py-3";

/** Makes an area, or changes the name and the icon of one. */
export function AreaForm({
  area,
  noteCount = 0,
  onSave,
  onRemove,
}: {
  area?: Area;
  noteCount?: number;
  /** Rejects when it was not saved. */
  onSave: (fields: Pick<Area, "name" | "icon">) => Promise<unknown>;
  onRemove?: () => void;
}) {
  const group = useId();
  const [name, setName] = useState(area?.name ?? "");
  const [icon, setIcon] = useState(area?.icon ?? FIRST_ICON);
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  return (
    <form
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        setChecked(true);
        if (saving || !name.trim()) return;
        setSaving(true);
        await onSave({ name: name.trim(), icon }).catch(() => setSaving(false));
      }}
      className="flex flex-col gap-4"
    >
      <Input
        label="Nombre"
        placeholder="Por ejemplo, Recetas"
        maxLength={60}
        autoComplete="off"
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={checked && !name.trim() ? "Ponle un nombre" : undefined}
      />
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-text-muted">Icono</legend>
        <div className="grid grid-cols-6 gap-2">
          {Object.entries(AREA_ICONS).map(([key, { label, Icon }]) => (
            <label
              key={key}
              className="hub-press flex min-h-12 items-center justify-center rounded-xl border border-border bg-surface text-[1.375rem] text-text-muted has-[:checked]:border-brand has-[:checked]:bg-brand has-[:checked]:text-brand-contrast has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand"
            >
              <input
                type="radio"
                name={`${group}-icon`}
                aria-label={label}
                checked={key === icon}
                onChange={() => setIcon(key)}
                className="sr-only"
              />
              <Icon />
            </label>
          ))}
        </div>
      </fieldset>
      {onRemove && noteCount ? (
        <p className="text-xs text-text-muted">
          {noteCount === 1
            ? "Si borras el área, su nota queda en Sin área. No se borra."
            : `Si borras el área, sus ${noteCount} notas quedan en Sin área. No se borra ninguna.`}
        </p>
      ) : null}
      <div className={FOOT}>
        {onRemove ? (
          <Button type="button" variant="secondary" onClick={onRemove} className="hub-press flex-none !rounded-xl !text-danger">
            Borrar área
          </Button>
        ) : null}
        <Button type="submit" disabled={saving} className="hub-press flex-1 !rounded-xl">
          {saving ? "Guardando…" : area ? "Guardar" : "Crear área"}
        </Button>
      </div>
    </form>
  );
}

/** Where a note is kept, and the way to delete it. */
export function MoveForm({
  place,
  areas,
  notes,
  onSave,
  onRemove,
}: {
  place: Place;
  areas: Area[];
  notes: NoteRow[];
  onSave: (fields: Pick<Place, "area_id" | "group_name">) => Promise<unknown>;
  onRemove: () => void;
}) {
  const [areaId, setAreaId] = useState(place.area_id);
  const [group, setGroup] = useState(place.group_name ?? "");
  const [saving, setSaving] = useState(false);
  const groups = groupsOf(notes.filter(inArea(areaId ?? NO_AREA)));
  const choose = (id: string | null) => {
    // A group is of its area.
    if (id !== areaId) setGroup("");
    setAreaId(id);
  };
  return (
    <form
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (saving) return;
        setSaving(true);
        await onSave({ area_id: areaId, group_name: group.trim() || null })
          .catch(() => setSaving(false));
      }}
      className="flex flex-col gap-5"
    >
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-text-muted">Área</legend>
        <div className="note-chips flex flex-wrap gap-2">
          {[...areas, { id: null, name: "Sin área" }].map(({ id, name }) => (
            <FilterChip key={id ?? NO_AREA} selected={id === areaId} onClick={() => choose(id)}>
              {name}
            </FilterChip>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-col gap-2">
        {groups.length ? (
          <div role="group" aria-label="Grupos de esta área" className="note-chips order-2 flex flex-wrap gap-2">
            {groups.map((name) => (
              <FilterChip key={name} selected={name === group} onClick={() => setGroup(name === group ? "" : name)}>
                {name}
              </FilterChip>
            ))}
          </div>
        ) : null}
        <Input
          label="Grupo"
          maxLength={60}
          autoComplete="off"
          placeholder={groups.length ? "Escribe uno nuevo o escoge" : "Opcional, por ejemplo Semestre 5"}
          value={group}
          onChange={(event) => setGroup(event.target.value)}
        />
      </div>
      <div className={FOOT}>
        <Button type="button" variant="secondary" onClick={onRemove} className="hub-press flex-none !rounded-xl !text-danger">
          Borrar nota
        </Button>
        <Button type="submit" disabled={saving} className="hub-press flex-1 !rounded-xl">
          {saving ? "Guardando…" : "Guardar"}
        </Button>
      </div>
    </form>
  );
}

/** The same note was saved in two places, and neither version is lost without asking. */
export function VersionChoice({
  draft,
  timeZone,
  onMine,
  onOther,
  onApart,
}: {
  draft: NoteDraft;
  timeZone: string;
  onMine: () => void;
  onOther: () => void;
  onApart: () => void;
}) {
  const { other } = draft;
  const wide = "hub-press w-full !rounded-xl";
  return (
    <div className="flex flex-col gap-4">
      <p>
        {other
          ? "Se guardó otra versión mientras escribías aquí. Escoge con cuál sigues."
          : "Se borró en otra pantalla mientras escribías aquí."}
      </p>
      {other ? (
        <div className="hub-card px-4 py-3 [overflow-wrap:anywhere]">
          <p className="text-xs text-text-muted">La otra, guardada: {whenLabel(other.edited_at, timeZone)}</p>
          <p className="mt-1 line-clamp-2 font-semibold">
            {noteName({ title: other.title, excerpt: excerptOf(other.body) })}
          </p>
          <p className="mt-0.5 line-clamp-3 text-sm text-text-muted">{excerptOf(other.body)}</p>
        </div>
      ) : null}
      <div className="flex flex-col gap-2">
        {other ? (
          <>
            <Button type="button" onClick={onMine} className={wide}>Dejar la que estoy escribiendo</Button>
            <Button type="button" variant="secondary" onClick={onOther} className={wide}>Usar la otra</Button>
            <Button type="button" variant="secondary" onClick={onApart} className={wide}>
              Guardar la mía como nota nueva
            </Button>
          </>
        ) : (
          <>
            <Button type="button" onClick={onApart} className={wide}>Guardar como nota nueva</Button>
            <Button type="button" variant="secondary" onClick={onOther} className={`${wide} !text-danger`}>
              Descartar lo que escribí
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

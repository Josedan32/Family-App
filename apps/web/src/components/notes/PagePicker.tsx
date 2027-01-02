"use client";

import { createElement, useEffect, useState } from "react";

import { Button } from "@/components/ui/Button";
import { IconArrowDown, IconArrowUp, IconSearch } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import {
  areaIcon, aroundHit, fold, named, NO_AREA, noteName, whenLabel,
  type Area, type NoteRow, type NoteTree,
} from "@/lib/notes/notes";

import { walk } from "./ActionMenu";
import { PageIcon } from "./PageIcon";
import { useNoteSearch, type Spot } from "./useNotes";

const RECENT = 8;
const SHOWN = 60;
const PAUSE_MS = 200;

function Field({
  label, value, onChange,
}: { label: string; value: string; onChange: (text: string) => void }) {
  return (
    <div className="relative">
      <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lg text-text-muted" />
      <input
        // The window is opened to write here.
        ref={(field) => {
          if (field && !field.dataset.met) {
            field.dataset.met = "";
            setTimeout(() => field.focus());
          }
        }}
        type="search"
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        enterKeyHint="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-[52px] w-full rounded-xl border border-outline bg-surface pl-11 pr-3.5 text-base"
      />
    </div>
  );
}

const Hit = ({ text, query }: { text: string; query: string }) => {
  const parts = aroundHit(text, query);
  if (!parts) return text;
  return (
    <>
      {parts[0]}
      <mark className="rounded bg-brand-tint font-semibold text-brand">{parts[1]}</mark>
      {parts[2]}
    </>
  );
};

const ROW =
  "hub-row flex min-h-14 w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left active:bg-surface-sunken disabled:opacity-50";

function onKey(event: React.KeyboardEvent<HTMLElement>) {
  walk(event, "[data-row]:not(:disabled)");
}

/** Any page, by its title or by what it says. */
export function SearchPages({
  tree,
  areas,
  timeZone,
  onOpen,
}: {
  tree: NoteTree;
  areas: Area[];
  timeZone: string;
  onOpen: (id: string) => void;
}) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), text.trim() ? PAUSE_MS : 0);
    return () => clearTimeout(timer);
  }, [text]);
  const search = useNoteSearch(query);
  const recent = [...tree.notes].sort((a, b) => b.edited_at.localeCompare(a.edited_at)).slice(0, RECENT);
  const found: readonly NoteRow[] | undefined = query ? search.data : recent;
  return (
    <form
      role="search"
      onKeyDown={onKey}
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim() === query && found?.length) onOpen(found[0].id);
      }}
      className="flex flex-col gap-3"
    >
      <Field label="Buscar en tus páginas" value={text} onChange={setText} />
      {!found ? (
        search.isError ? (
          <LoadError onRetry={() => void search.refetch()} />
        ) : (
          <div role="status" aria-label="Buscando" className="h-40 animate-pulse rounded-xl bg-surface-sunken" />
        )
      ) : (
        <>
          <p role="status" className={query ? "sr-only" : "px-2.5 text-sm font-semibold text-text-muted"}>
            {query ? `${found.length} resultados` : found.length ? "Recientes" : "Todavía no hay páginas"}
          </p>
          {query && !found.length ? (
            <p className="py-8 text-center text-text-muted [overflow-wrap:anywhere]">Nada con «{query}».</p>
          ) : null}
          <ul className="-mx-2.5">
            {found.slice(0, SHOWN).map((page) => (
              <li key={page.id}>
                <button type="button" data-row onClick={() => onOpen(page.id)} className={ROW}>
                  <PageIcon icon={page.icon} className="text-[1.375rem] text-text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium"><Hit text={noteName(page)} query={query} /></span>
                    <span className="block truncate text-xs text-text-muted">{tree.path(page, areas)}</span>
                    {query && page.excerpt ? (
                      <span className="mt-0.5 line-clamp-2 text-sm text-text-muted [overflow-wrap:anywhere]">
                        <Hit text={page.excerpt} query={query} />
                      </span>
                    ) : null}
                  </span>
                  <span className="flex-none text-xs text-text-muted">{whenLabel(page.edited_at, timeZone)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </form>
  );
}

/** Another place for a page: one up or down where it is, an area, or inside another page. */
export function MovePage({
  page,
  tree,
  areas,
  onMove,
}: {
  page: NoteRow;
  tree: NoteTree;
  areas: Area[];
  /** False when it was not moved. */
  onMove: (to: Spot) => Promise<boolean>;
}) {
  const [text, setText] = useState("");
  const [moving, setMoving] = useState(false);
  const branch = new Set([page.id, ...tree.below(page.id).map(({ id }) => id)]);
  const siblings = tree.siblings(page);
  const at = siblings.findIndex(({ id }) => id === page.id);
  const wanted = fold(text.trim());
  const roots = [...areas.map(({ id, name }) => ({ id: id as string | null, name })), { id: null, name: "Sin área" }]
    .filter(({ name }) => fold(name).includes(wanted));
  const pages = named(tree.notes, text).filter(({ id }) => !branch.has(id));
  const go = async (to: Spot) => {
    setMoving(true);
    if (!(await onMove(to))) setMoving(false);
  };
  const step = (by: number) =>
    void go({ parent_id: page.parent_id, area_id: page.area_id, position: at + by });
  return (
    <div onKeyDown={onKey} className="flex flex-col gap-3">
      {siblings.length > 1 ? (
        <div className="flex gap-2">
          <Button type="button" variant="secondary" disabled={moving || at === 0} onClick={() => step(-1)} className="hub-press flex-1 !rounded-xl">
            <span className="flex items-center justify-center gap-2"><IconArrowUp /> Subir</span>
          </Button>
          <Button type="button" variant="secondary" disabled={moving || at === siblings.length - 1} onClick={() => step(1)} className="hub-press flex-1 !rounded-xl">
            <span className="flex items-center justify-center gap-2"><IconArrowDown /> Bajar</span>
          </Button>
        </div>
      ) : null}
      <Field label="Buscar a dónde" value={text} onChange={setText} />
      {!roots.length && !pages.length ? (
        <p role="status" className="py-8 text-center text-text-muted [overflow-wrap:anywhere]">Nada con «{text.trim()}».</p>
      ) : null}
      <ul aria-label="Áreas" className="-mx-2.5">
        {roots.map(({ id, name }) => {
          const here = page.parent_id === null && page.area_id === id;
          return (
            <li key={id ?? NO_AREA}>
              <button
                type="button"
                data-row
                disabled={moving || here}
                onClick={() => void go({ parent_id: null, area_id: id })}
                className={ROW}
              >
                {createElement(areaIcon(areas.find((area) => area.id === id)), { className: "flex-none text-[1.375rem] text-brand" })}
                <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{name}</span>
                {here ? <span className="flex-none text-xs text-text-muted">Está aquí</span> : null}
              </button>
            </li>
          );
        })}
      </ul>
      {pages.length ? (
        <>
          <h3 className="text-sm font-semibold text-text-muted">Dentro de otra página</h3>
          <ul aria-label="Páginas" className="-mx-2.5 -mt-1">
            {pages.slice(0, SHOWN).map((one) => {
              const here = one.id === page.parent_id;
              return (
                <li key={one.id}>
                  <button
                    type="button"
                    data-row
                    disabled={moving || here}
                    onClick={() => void go({ parent_id: one.id, area_id: one.area_id })}
                    className={ROW}
                  >
                    <PageIcon icon={one.icon} className="text-[1.375rem] text-text-muted" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{noteName(one)}</span>
                      <span className="block truncate text-xs text-text-muted">{tree.path(one, areas)}</span>
                    </span>
                    {here ? <span className="flex-none text-xs text-text-muted">Está aquí</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
          {pages.length > SHOWN ? (
            <p className="text-sm text-text-muted">Hay {pages.length - SHOWN} más. Búscalas por su nombre.</p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

"use client";

import { createElement, useEffect, useState } from "react";

import { SearchField } from "@/components/ui/filters";
import { IconNote, IconPushPin } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import {
  areaIcon, aroundHit, blocksOf, inArea, NO_AREA, noteCount, noteName, pinnedOf, recentOf,
  whenLabel, type Area, type NoteRow,
} from "@/lib/notes/notes";

import { useNoteSearch, useNoteStore } from "./useNotes";

/** As many as are drawn at once, of each group. */
const STEP = 50;
const RECENT = 6;
const SEARCH_WAIT_MS = 250;
const SEARCH_MAX = 200;

interface Look {
  areas: Area[];
  timeZone: string;
  openId: string | null;
  onOpen: (id: string) => void;
}

function Marked({ text, query }: { text: string; query?: string }) {
  const hit = query ? aroundHit(text, query) : null;
  if (!hit) return <>{text}</>;
  return (
    <>
      {hit[0]}
      <mark className="rounded bg-brand-tint font-semibold text-brand">{hit[1]}</mark>
      {hit[2]}
    </>
  );
}

function Row({
  note, areas, timeZone, openId, onOpen, query, withArea,
}: Look & { note: NoteRow; query?: string; withArea?: boolean }) {
  const open = note.id === openId;
  const where = withArea ? (areas.find(({ id }) => id === note.area_id)?.name ?? "Sin área") : null;
  return (
    <li>
      <button
        type="button"
        data-note={note.id}
        aria-current={open || undefined}
        onClick={() => onOpen(note.id)}
        className={`hub-row hub-press flex min-h-[4.25rem] w-full items-center gap-3 px-3.5 py-2.5 text-left focus-visible:!-outline-offset-2 ${
          open ? "md:bg-surface-sunken" : ""
        }`}
      >
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <span className="line-clamp-2 text-base font-semibold leading-snug">
            <Marked text={noteName(note)} query={query} />
          </span>
          {note.excerpt && note.title.trim() ? (
            <span className="mt-0.5 line-clamp-2 text-xs text-text-muted">
              <Marked text={note.excerpt} query={query} />
            </span>
          ) : null}
          <span className="mt-0.5 block text-xs text-text-muted">
            {note.unsaved ? <span className="font-semibold text-danger">Sin guardar</span> : whenLabel(note.edited_at, timeZone)}
            {where ? ` · ${where}` : ""}
          </span>
        </span>
        {note.pinned ? (
          <>
            <IconPushPin filled className="flex-none text-base text-brand" />
            <span className="sr-only">Fijada</span>
          </>
        ) : null}
      </button>
    </li>
  );
}

function Block({
  title, notes, label, ...look
}: Look & {
  title: string | null;
  /** Its name for a screen reader, when nothing is written over it. */
  label?: string;
  notes: NoteRow[];
  query?: string;
  withArea?: boolean;
}) {
  const [limit, setLimit] = useState(STEP);
  if (!notes.length) return null;
  const left = notes.length - limit;
  return (
    <section aria-label={title ?? label} className="hub-card overflow-hidden">
      {title ? (
        <h2 className="border-b border-border px-3.5 pb-2.5 pt-3.5 text-base font-semibold [overflow-wrap:anywhere]">
          {title}
        </h2>
      ) : null}
      <ul className="flex flex-col divide-y divide-border">
        {notes.slice(0, limit).map((note) => <Row key={note.id} note={note} {...look} />)}
      </ul>
      {left > 0 ? (
        <button
          type="button"
          onClick={() => setLimit(limit + STEP)}
          className="hub-row w-full border-t border-border px-3.5 text-sm font-semibold text-brand focus-visible:!-outline-offset-2"
        >
          Ver más, {left === 1 ? "falta 1" : `faltan ${left}`}
        </button>
      ) : null}
    </section>
  );
}

function Results({ text, area, ...look }: Look & { text: string; area: string | null }) {
  const store = useNoteStore();
  const [query, setQuery] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const search = useNoteSearch(query);
  const live = new Set(look.areas.map(({ id }) => id));
  const found = search.data
    ?.filter(({ id }) => !store.leaving.has(id))
    .map((note): NoteRow =>
      note.area_id && !live.has(note.area_id) ? { ...note, area_id: null, group_name: null } : note)
    .filter((note) => !area || inArea(area)(note));
  if (!found) {
    return search.isError ? (
      <LoadError onRetry={() => void search.refetch()} />
    ) : (
      <div role="status" aria-label="Buscando" className="h-40 animate-pulse rounded-[20px] bg-surface-sunken" />
    );
  }
  return (
    <>
      <p role="status" className={found.length ? "sr-only" : "px-1 py-3 text-text-muted [overflow-wrap:anywhere]"}>
        {found.length
          ? `${found.length} ${found.length === 1 ? "resultado" : "resultados"}`
          : `Nada coincide con «${query.trim()}».`}
      </p>
      <Block key={query} title={null} label="Resultados" notes={found} query={query} withArea={!area} {...look} />
    </>
  );
}

function AreaTile({ area, count, onOpen }: { area?: Area; count: number; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        data-area={area?.id ?? NO_AREA}
        onClick={onOpen}
        className="hub-card hub-row hub-press flex h-full w-full flex-col items-start gap-2 !rounded-2xl !p-3 text-left"
      >
        <span className="flex w-full items-center justify-between gap-2">
          <span aria-hidden="true" className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-brand-tint text-[1.375rem] text-brand">
            {createElement(areaIcon(area))}
          </span>
          <span aria-hidden="true" className="tabular text-base text-text-muted">{count}</span>
        </span>
        <span className="w-full font-semibold leading-snug [overflow-wrap:anywhere]">{area?.name ?? "Sin área"}</span>
        <span className="sr-only">{noteCount(count)}</span>
      </button>
    </li>
  );
}

/** Everything that was written, or what is in one area. */
export function NoteIndex({
  notes,
  area,
  areaName,
  onArea,
  onNewArea,
  ...look
}: Look & {
  notes: NoteRow[];
  area: string | null;
  areaName: string;
  onArea: (id: string) => void;
  onNewArea: () => void;
}) {
  const [text, setText] = useState("");
  const own = area ? notes.filter(inArea(area)) : notes;
  const count = (id: string) => notes.filter(inArea(id)).length;
  const loose = count(NO_AREA);
  return (
    <div className="flex flex-col gap-4">
      <SearchField
        value={text}
        onChange={(next) => setText(next.slice(0, SEARCH_MAX))}
        placeholder={area ? "Buscar en esta área" : "Buscar en tus notas"}
      />
      {text.trim() ? (
        <Results text={text} area={area} {...look} />
      ) : area ? (
        own.length ? (
          blocksOf(own).map(({ title, notes: some }) => (
            <Block key={title ?? ""} title={title} label={`Notas de ${areaName}`} notes={some} {...look} />
          ))
        ) : (
          <div className="hub-card flex flex-col items-center gap-2.5 px-5 py-9 text-center">
            <IconNote className="text-[2.5rem] text-text-muted" />
            <h2 className="text-[1.375rem] font-semibold">Sin notas aquí</h2>
            <p className="text-text-muted [overflow-wrap:anywhere]">
              Lo que escribas desde esta pantalla queda en {areaName}.
            </p>
          </div>
        )
      ) : (
        <>
          <Block title="Fijadas" notes={pinnedOf(own)} withArea {...look} />
          <section aria-label="Áreas">
            <div className="mb-1 flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Áreas</h2>
              <button type="button" data-tour="notes.area" onClick={onNewArea} className="hub-press px-1 font-semibold text-brand">
                Nueva área
              </button>
            </div>
            {look.areas.length || loose ? (
              <ul className="grid grid-cols-2 gap-2.5 md:max-lg:grid-cols-1">
                {look.areas.map((one) => (
                  <AreaTile key={one.id} area={one} count={count(one.id)} onOpen={() => onArea(one.id)} />
                ))}
                {loose ? <AreaTile count={loose} onOpen={() => onArea(NO_AREA)} /> : null}
              </ul>
            ) : null}
          </section>
          <Block title="Recientes" notes={recentOf(own).slice(0, RECENT)} withArea {...look} />
        </>
      )}
    </div>
  );
}

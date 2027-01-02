"use client";

import dynamic from "next/dynamic";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { IconChevronLeft, IconDotsThree, IconStar } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { Sheet } from "@/components/ui/Sheet";
import { withoutPages, withPages } from "@/lib/notes/document";
import type { NoteDraft, Screen } from "@/lib/notes/draft";
import {
  noteName, TITLE_MAX, type Area, type NoteRow, type NoteTree, type Place,
} from "@/lib/notes/notes";
import { pushToast } from "@/lib/toast";

import type { Pages } from "./editor/context";
import type { EditorHandle } from "./editor/PageEditor";
import { IconPicker } from "./IconPicker";
import { PageIcon } from "./PageIcon";
import { useNoteChanges, useNoteStore } from "./useNotes";

/** As many pages one inside another as the API takes. */
const MAX_LEVELS = 20;
/** The last ones before the page. The rest are behind a "…". */
const CRUMBS = 2;

const Waiting = () => (
  <div role="status" aria-label="Abriendo la página" className="flex flex-col gap-3">
    <div className="h-4 w-3/4 animate-pulse rounded bg-surface-sunken" />
    <div className="h-4 w-1/2 animate-pulse rounded bg-surface-sunken" />
  </div>
);

const PageEditor = dynamic(() => import("./editor/PageEditor"), {
  ssr: false,
  loading: ({ error, retry }) => (error && retry ? <LoadError onRetry={retry} /> : <Waiting />),
});

function SaveMark({ draft, onChoose }: { draft: NoteDraft; onChoose: () => void }) {
  const problem = {
    failed: { says: "No se pudo guardar", does: "Reintentar", act: () => void draft.flush() },
    changed: { says: "Cambió en otra pantalla", does: "Escoger", act: onChoose },
  }[draft.state as string];
  return (
    <div className="flex min-h-6 min-w-0 items-center text-sm text-text-muted">
      {/* Said aloud only when it goes wrong: at every pause it would talk over the writing. */}
      <span role="alert" className="min-w-0 text-right font-semibold leading-tight text-danger">{problem?.says}</span>
      {problem ? (
        <button type="button" onClick={problem.act} className="min-h-11 flex-none px-2 font-semibold text-brand underline underline-offset-4">
          {problem.does}
        </button>
      ) : (
        <span data-save={draft.state}>{draft.state === "saving" ? "Guardando…" : "Guardado"}</span>
      )}
    </div>
  );
}

/** Icon, title and text. It is drawn again, with `key`, when another version takes its place. */
function Paper({
  draft,
  place,
  tree,
  areas,
  isNew,
  onOpen,
  onNew,
  onSearch,
}: {
  draft: NoteDraft;
  place: Place;
  tree: NoteTree;
  areas: Area[];
  isNew: boolean;
  onOpen: (id: string) => void;
  /** A page created from this text, to go on writing in it. */
  onNew: (id: string) => void;
  onSearch: () => void;
}) {
  const store = useNoteStore();
  const { saidRemoved } = useNoteChanges();
  const [first] = useState(() => draft.written);
  const [title, setTitle] = useState(first.title);
  const [icon, setIcon] = useState(first.icon);
  const [initial, setInitial] = useState(first.content);
  const [picking, setPicking] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const now = useRef(first);
  const body = useRef<EditorHandle | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  /** The title when Enter was pressed, if the editor had not arrived: what follows is of the text. */
  const awaited = useRef<string | null>(null);

  useEffect(() => {
    const screen: Screen = {
      read: () => (body.current ? { ...now.current, content: body.current.read() } : now.current),
      movePages(gone, added, like) {
        if (body.current) return body.current.movePages(gone, added, like);
        const content = withPages(withoutPages(now.current.content, gone), added, like);
        now.current = { ...now.current, content };
        setInitial(content);
      },
    };
    store.show(draft);
    draft.attach(screen);
    return () => draft.detach(screen);
  }, [store, draft]);

  useEffect(() => {
    if (isNew) field.current?.focus();
  }, [isNew]);

  const ready = useCallback(
    (handle: EditorHandle, canonical: typeof initial, onlyRead: boolean) => {
      draft.opened(now.current.content, canonical);
      body.current = handle;
      setReadOnly(onlyRead);
      const wanted = awaited.current;
      if (wanted === null) return;
      const { title: typed } = now.current;
      if (typed.startsWith(wanted)) {
        now.current = { ...now.current, title: wanted };
        setTitle(wanted);
        handle.focus(typed.slice(wanted.length));
      } else {
        handle.focus();
      }
      // React may put the editor on the screen twice, and the first focus is lost.
      setTimeout(() => (awaited.current = null));
    },
    [draft],
  );

  const pages = useMemo<Pages>(() => ({
    tree,
    areas,
    open: (id) => (store.drafts.get(id)?.exists === false ? onNew(id) : onOpen(id)),
    isPage: (id) => tree.get(id) !== undefined,
    startInside() {
      if (tree.above(draft.id).length + 1 >= MAX_LEVELS) {
        pushToast({ message: "No caben más páginas una dentro de otra.", key: "notes-deep" });
        return null;
      }
      const { area_id } = place;
      return store.start({ parent_id: draft.id, area_id }, { inText: true }).id;
    },
    onRemoved: (ids, undo) =>
      saidRemoved(ids.map((id) => noteName(tree.get(id) ?? { title: "" })), ids, undo),
    search: onSearch,
  }), [tree, areas, store, draft, place, onNew, onOpen, onSearch, saidRemoved]);

  return (
    <div className="note-paper mx-auto flex w-full max-w-[824px] flex-1 flex-col gap-3 pb-20 pt-3">
      <button
        type="button"
        aria-label="Cambiar el icono"
        disabled={readOnly}
        onClick={() => setPicking(true)}
        className="hub-press -ml-2 flex h-[60px] w-[60px] items-center justify-center rounded-[14px] text-[2.5rem] text-brand"
      >
        <PageIcon icon={icon} />
      </button>
      {/* The field is as high as its text, which the copy under it measures. */}
      <div className="grid text-[1.75rem] font-bold md:text-[2.5rem] leading-[1.15] tracking-[-0.025em] [overflow-wrap:anywhere]">
        <span aria-hidden="true" className="invisible whitespace-pre-wrap [grid-area:1/1]">
          {title || "Sin título"}{" "}
        </span>
        <textarea
          ref={field}
          rows={1}
          maxLength={TITLE_MAX}
          aria-label="Título"
          placeholder="Sin título"
          autoComplete="off"
          enterKeyHint="next"
          readOnly={readOnly}
          value={title}
          onChange={(event) => {
            const next = event.target.value.replace(/\s*\n\s*/g, " ");
            now.current = { ...now.current, title: next };
            setTitle(next);
            draft.touch();
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (body.current) body.current.focus();
            else {
              awaited.current = title;
              event.currentTarget.setSelectionRange(title.length, title.length);
            }
          }}
          className="field-bare note-title w-full min-w-0 resize-none overflow-hidden bg-transparent p-0 outline-none [grid-area:1/1] placeholder:text-text-muted"
        />
      </div>
      <PageEditor initial={initial} pages={pages} onReady={ready} onChange={() => draft.touch()} />
      <Sheet animated side open={picking} onClose={() => setPicking(false)} title="Icono de la página">
        <IconPicker
          canClear
          icon={icon}
          onPick={(next) => {
            now.current = { ...now.current, icon: next };
            setIcon(next);
            setPicking(false);
            draft.touch();
          }}
        />
      </Sheet>
    </div>
  );
}

function Crumbs({
  area, above, onOpen,
}: { area: Area | undefined; above: NoteRow[]; onOpen: (id: string) => void }) {
  const hidden = Math.max(0, above.length - CRUMBS);
  const way = [
    { key: "area", name: area?.name ?? "Sin área" },
    ...(hidden ? [{ key: "more", name: "…" }] : []),
    ...above.slice(hidden).map((page) => ({ key: page.id, name: noteName(page), id: page.id })),
  ];
  return (
    <nav aria-label="Dónde está" className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-text-muted max-md:hidden">
      {way.map(({ key, name, ...one }, at) => (
        <Fragment key={key}>
          {at ? <span aria-hidden="true" className="flex-none">/</span> : null}
          {"id" in one && one.id ? (
            <button type="button" onClick={() => onOpen(one.id!)} className="hub-press min-h-11 min-w-0 max-w-[11rem] truncate">
              {name}
            </button>
          ) : (
            <span className="min-w-0 max-w-[11rem] truncate">{name}</span>
          )}
        </Fragment>
      ))}
    </nav>
  );
}

export function PageView({
  draft,
  page,
  place,
  tree,
  areas,
  isNew,
  sectionRef,
  onUp,
  onOpen,
  onNew,
  onSearch,
  onPin,
  onMenu,
  onChoose,
}: {
  draft: NoteDraft;
  page: NoteRow | undefined;
  place: Place;
  tree: NoteTree;
  areas: Area[];
  isNew: boolean;
  sectionRef: React.Ref<HTMLElement>;
  /** To the page it is in, or to the tree. */
  onUp: (id: string | null) => void;
  onOpen: (id: string) => void;
  onNew: (id: string) => void;
  onSearch: () => void;
  onPin: (pinned: boolean) => void;
  onMenu: (anchor: DOMRect) => void;
  onChoose: () => void;
}) {
  const name = page ? noteName(page) : "Página nueva";
  const above = page ? tree.above(page.id) : [];
  const parent = above.at(-1);
  const pinned = page?.pinned ?? false;
  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label={name}
      className="flex min-w-0 flex-col outline-none max-md:min-h-[calc(100dvh-12rem)] md:min-h-[calc(100dvh-2.5rem)]"
    >
      {/* On a phone the page is this one, and its title is a field. */}
      <h1 className="sr-only md:hidden">{name}</h1>
      <div className="note-bar flex min-h-11 items-center gap-1">
        <button
          type="button"
          aria-label={`Volver a ${parent ? noteName(parent) : "Notas"}`}
          onClick={() => onUp(parent?.id ?? null)}
          className="hub-press -ml-3 flex min-h-11 min-w-11 flex-1 items-center gap-1 text-left text-text-muted md:hidden"
        >
          <span className="flex w-11 flex-none justify-center text-[1.375rem] text-brand"><IconChevronLeft /></span>
          <span className="truncate text-sm">{parent ? noteName(parent) : "Notas"}</span>
        </button>
        <Crumbs area={areas.find(({ id }) => id === place.area_id)} above={above} onOpen={onOpen} />
        <SaveMark draft={draft} onChoose={onChoose} />
        <button
          type="button"
          aria-pressed={pinned}
          aria-label="Favorita"
          title={pinned ? "Quitar de favoritas" : "Agregar a favoritas"}
          onClick={() => onPin(!pinned)}
          className={`hub-press flex h-11 w-11 flex-none items-center justify-center text-[1.375rem] ${
            pinned ? "text-brand" : "text-text-muted"
          }`}
        >
          <IconStar filled={pinned} />
        </button>
        <button
          type="button"
          aria-label="Opciones de la página"
          onClick={(event) => onMenu(event.currentTarget.getBoundingClientRect())}
          className="hub-press -mr-2.5 flex h-11 w-11 flex-none items-center justify-center text-[1.75rem] text-text-muted md:mr-0"
        >
          <IconDotsThree />
        </button>
      </div>
      <Paper
        key={draft.version}
        draft={draft}
        place={place}
        tree={tree}
        areas={areas}
        isNew={isNew}
        onOpen={onOpen}
        onNew={onNew}
        onSearch={onSearch}
      />
    </section>
  );
}

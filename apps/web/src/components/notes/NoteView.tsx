"use client";

import dynamic from "next/dynamic";
import { createElement, useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { IconChevronLeft, IconDotsThree, IconPushPin } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import type { NoteDraft } from "@/lib/notes/draft";
import { areaIcon, TITLE_MAX, type Area, type Place } from "@/lib/notes/notes";

import type { BodyHandle } from "./NoteBody";
import { useNoteStore } from "./useNotes";

const Waiting = () => (
  <div role="status" aria-label="Abriendo la nota" className="flex flex-col gap-3">
    <div className="h-4 w-3/4 animate-pulse rounded bg-surface-sunken" />
    <div className="h-4 w-1/2 animate-pulse rounded bg-surface-sunken" />
  </div>
);

const NoteBody = dynamic(() => import("./NoteBody"), {
  ssr: false,
  loading: ({ error, retry }) => (error && retry ? <LoadError onRetry={retry} /> : <Waiting />),
});

function SaveMark({ draft, onChoose }: { draft: NoteDraft; onChoose: () => void }) {
  const problem = {
    failed: { says: "No se pudo guardar", does: "Reintentar", act: () => void draft.flush() },
    changed: { says: "Cambió en otra pantalla", does: "Escoger", act: onChoose },
  }[draft.state as string];
  return (
    <div className="flex min-h-6 flex-none items-center text-sm text-text-muted">
      {/* Said aloud only when it goes wrong: at every pause it would talk over the writing. */}
      <span role="alert" className="font-semibold text-danger">{problem?.says}</span>
      {problem ? (
        <button type="button" onClick={problem.act} className="min-h-11 px-2 font-semibold text-brand underline underline-offset-4">
          {problem.does}
        </button>
      ) : (
        <span data-save={draft.state}>
          {draft.state === "saving"
            ? "Guardando…"
            : draft.exists ? "Guardado" : "Se guarda sola"}
        </span>
      )}
    </div>
  );
}

/** Title and text. It is drawn again, with `key`, when another version takes its place. */
function Paper({
  draft,
  isNew,
  onRemove,
}: {
  draft: NoteDraft;
  isNew: boolean;
  onRemove: () => void;
}) {
  const store = useNoteStore();
  const [first] = useState(() => draft.written);
  const [title, setTitle] = useState(first.title);
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const [writing, setWriting] = useState(false);
  const titleNow = useRef(first.title);
  const body = useRef<BodyHandle | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  /** Enter was pressed on the title before the editor had arrived. */
  const awaited = useRef(false);

  useEffect(() => {
    const read = () => ({ title: titleNow.current, body: body.current?.read() ?? first.body });
    store.show(draft, read);
    return () => draft.detach(read);
  }, [store, draft, first]);

  useEffect(() => {
    if (isNew) field.current?.focus();
  }, [isNew]);

  const ready = useCallback(
    (handle: BodyHandle, canonical: string) => {
      draft.opened(first.body, canonical);
      body.current = handle;
      if (awaited.current) handle.focus();
      awaited.current = false;
    },
    [draft, first],
  );

  return (
    <div
      className="flex flex-1 flex-col gap-4"
      onFocus={() => setWriting(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setWriting(false);
      }}
    >
      <div ref={setTools} className="contents" />
      <div className="note-paper hub-card flex flex-1 flex-col gap-3 px-[18px] pb-8 pt-5 lg:px-8 lg:pb-10 lg:pt-7">
        {/* The field is as high as its text, which the copy under it measures. */}
        <div className="grid text-[1.375rem] font-bold leading-[1.2] tracking-tight [overflow-wrap:anywhere] lg:text-[1.75rem]">
          <span aria-hidden="true" className="invisible whitespace-pre-wrap [grid-area:1/1]">
            {title || "Título"}{" "}
          </span>
          <textarea
            ref={field}
            rows={1}
            maxLength={TITLE_MAX}
            aria-label="Título"
            placeholder="Título"
            autoComplete="off"
            enterKeyHint="next"
            value={title}
            onChange={(event) => {
              const next = event.target.value.replace(/\s*\n\s*/g, " ");
              titleNow.current = next;
              setTitle(next);
              draft.touch();
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (body.current) body.current.focus();
              else awaited.current = true;
            }}
            className="field-bare note-title w-full min-w-0 resize-none overflow-hidden bg-transparent p-0 outline-none [grid-area:1/1] placeholder:text-text-muted"
          />
        </div>
        {draft.state === "empty" ? (
          <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-brand-tint px-3.5 py-2">
            <p className="min-w-40 flex-1 text-sm">
              Quedó sin texto. Si sales así, la nota sigue como estaba.
            </p>
            <Button type="button" variant="secondary" onClick={onRemove} className="hub-press !rounded-xl !text-danger">
              Borrar nota
            </Button>
          </div>
        ) : null}
        <NoteBody
          initial={first.body}
          tools={tools}
          writing={writing}
          onReady={ready}
          onChange={() => draft.touch()}
        />
      </div>
    </div>
  );
}

export function NoteView({
  draft,
  name,
  area,
  place,
  isNew,
  sectionRef,
  onBack,
  onPin,
  onMove,
  onRemove,
  onChoose,
}: {
  draft: NoteDraft;
  name: string;
  area: Area | undefined;
  place: Place;
  isNew: boolean;
  sectionRef: React.Ref<HTMLElement>;
  onBack: () => void;
  onPin: () => void;
  onMove: () => void;
  onRemove: () => void;
  onChoose: () => void;
}) {
  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label={name}
      className="flex min-w-0 flex-col gap-4 outline-none max-md:min-h-[calc(100dvh-12rem)] md:min-h-[calc(100dvh-3rem)]"
    >
      {/* On a phone the page is this note, and its title is a field. */}
      <h1 className="sr-only md:hidden">{name}</h1>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="Volver"
          onClick={onBack}
          className="hub-press -ml-3 flex h-11 w-11 flex-none items-center justify-center text-[1.375rem] text-brand md:hidden"
        >
          <IconChevronLeft />
        </button>
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3">
          <button
            type="button"
            onClick={onMove}
            className="hub-press flex max-w-full min-w-0 items-center gap-2 text-left font-semibold text-brand max-md:!min-h-8"
          >
            {createElement(areaIcon(area), { className: "flex-none text-[1.375rem]" })}
            <span className="sr-only">Mover de</span>
            <span className="truncate">
              {[area?.name ?? "Sin área", place.group_name].filter(Boolean).join(" · ")}
            </span>
          </button>
          <SaveMark draft={draft} onChoose={onChoose} />
        </div>
        <button
          type="button"
          aria-pressed={place.pinned}
          aria-label="Fijar"
          title={place.pinned ? "Quitar de fijadas" : "Fijar"}
          onClick={onPin}
          className={`hub-press flex h-11 w-11 flex-none items-center justify-center text-[1.375rem] ${
            place.pinned ? "text-brand" : "text-text-muted"
          }`}
        >
          <IconPushPin filled={place.pinned} />
        </button>
        <button
          type="button"
          aria-label="Opciones de la nota"
          onClick={onMove}
          className="hub-press -mr-2.5 flex h-11 w-11 flex-none items-center justify-center text-[1.75rem] text-text-muted md:mr-0"
        >
          <IconDotsThree />
        </button>
      </div>
      <Paper key={draft.version} draft={draft} isNew={isNew} onRemove={onRemove} />
    </section>
  );
}

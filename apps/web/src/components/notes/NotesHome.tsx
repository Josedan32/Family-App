"use client";

import { useEffect, useRef, useState } from "react";

import { AddButton } from "@/components/ui/AddButton";
import { Button } from "@/components/ui/Button";
import { IconChevronLeft, IconDotsThree, IconNote, IconPlus } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { Sheet } from "@/components/ui/Sheet";
import { useLeaveGuard } from "@/lib/leaveGuard";
import type { NoteDraft } from "@/lib/notes/draft";
import {
  blocksOf, inArea, NO_AREA, noteName, pinnedOf, recentOf, type Area, type NoteRow, type Place,
} from "@/lib/notes/notes";
import { pushToast } from "@/lib/toast";
import { useMediaQuery } from "@/lib/useMediaQuery";

import { AreaForm, MoveForm, VersionChoice } from "./NoteForms";
import { NoteIndex } from "./NoteIndex";
import { NoteView } from "./NoteView";
import { useNoteChanges, useNoteDraft, useNotes, useNoteStore, useSaveOnLeaving } from "./useNotes";
import { useNotesAddress } from "./useNotesAddress";

import "./notes.css";

type Panel =
  | { show: "new" }
  | { show: "area"; area: Area }
  | { show: "move"; draft: NoteDraft; place: Place };

const TITLE: Record<Panel["show"], string> = {
  new: "Nueva área", area: "Editar el área", move: "Mover la nota",
};

/**
 * iOS opens the keyboard only for a focus that happens within the touch, and the
 * note to write on is not drawn yet. This field holds it until it is.
 */
function holdKeyboard() {
  const field = document.createElement("input");
  field.setAttribute("aria-hidden", "true");
  field.tabIndex = -1;
  field.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
  document.body.append(field);
  field.focus({ preventScroll: true });
  setTimeout(() => field.remove(), 1_000);
}

function Notice({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="hub-card mx-auto flex w-full max-w-[40rem] flex-col items-center gap-2.5 px-5 py-9 text-center">
      <IconNote className="text-[2.5rem] text-text-muted" />
      <h2 className="text-[1.375rem] font-semibold">{title}</h2>
      {children}
    </div>
  );
}

const first = (notes: readonly NoteRow[], area: string | null) =>
  area
    ? blocksOf(notes.filter(inArea(area)))[0]?.notes[0]
    : (pinnedOf(notes)[0] ?? recentOf(notes)[0]);

export function NotesHome({ timeZone }: { timeZone: string }) {
  const query = useNotes();
  const changes = useNoteChanges();
  const store = useNoteStore();
  useSaveOnLeaving();
  const address = useNotesAddress();
  const wide = useMediaQuery("(min-width: 768px)", false);

  const notes = query.data?.notes;
  const areas = query.data?.areas ?? [];
  const openArea = areas.find(({ id }) => id === address.area);
  // An area that is gone leaves its address behind.
  const area = openArea?.id ?? (address.area === NO_AREA ? NO_AREA : null);
  const areaName = openArea?.name ?? "Sin área";

  // Beside the index there is always a note. The one first shown stays, even if
  // writing on another screen changes which one is first.
  const [beside, setBeside] = useState<{ area: string | null; id: string } | null>(null);
  const asked = address.note && !store.leaving.has(address.note) ? address.note : null;
  let noteId = asked;
  if (!asked && wide && notes) {
    const kept = beside?.area === area && notes.some(({ id }) => id === beside.id);
    noteId = kept ? beside.id : (first(notes, area)?.id ?? null);
    if (!kept && noteId) setBeside({ area, id: noteId });
  }
  const { draft, gone, failed, retry } = useNoteDraft(notes ? noteId : null);
  const [newest, setNewest] = useState<string | null>(null);

  const row = notes?.find(({ id }) => id === noteId);
  const place: Place | undefined = row ?? draft?.placed;
  const noteArea = areas.find(({ id }) => id === place?.area_id);

  const [panel, setPanel] = useState<Panel | null>(null);
  /** What is leaving the screen stays drawn until it has. */
  const [last, setLast] = useState<Panel | null>(null);
  if (panel && panel !== last) setLast(panel);
  const close = () => setPanel(null);

  /** The note whose question about versions was put off. */
  const [putOff, setPutOff] = useState<NoteDraft | null>(null);
  const choosing = draft?.state === "changed" && putOff !== draft;
  const [lastChoice, setLastChoice] = useState<NoteDraft | null>(null);
  if (choosing && lastChoice !== draft) setLastChoice(draft);

  const guard = useLeaveGuard(
    [...store.drafts.values()].some(({ state }) => state === "failed" || state === "changed"),
  );

  // On a phone one takes the place of the other, and the focus goes along.
  const heading = useRef<HTMLHeadingElement>(null);
  const section = useRef<HTMLElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const scrolled = useRef(0);
  const before = useRef<{ note: string | null; area: string | null; wide: boolean } | undefined>(undefined);
  const loaded = notes !== undefined;
  const ready = draft !== undefined || gone || failed;
  useEffect(() => {
    if (!loaded) return;
    const was = before.current;
    if (asked && !wide && !ready) return;
    before.current = { note: asked, area, wide };
    // Turning the phone or resizing the window opens nothing.
    if (!was || was.wide !== wide) return;
    const find = (name: string, id: string) =>
      root.current?.querySelector<HTMLElement>(`[data-${name}="${CSS.escape(id)}"]`);
    if (was.note !== asked && !wide) {
      if (asked) {
        if (asked !== newest) section.current?.focus({ preventScroll: true });
        window.scrollTo?.(0, 0);
        return;
      }
      if (was.area === area) {
        window.scrollTo?.(0, scrolled.current);
        (find("note", was.note!) ?? heading.current)?.focus({ preventScroll: true });
        return;
      }
    }
    if (was.area !== area) {
      const back = was.area && !area ? find("area", was.area) : null;
      (back ?? heading.current)?.focus({ preventScroll: !back });
      if (!back && !wide) window.scrollTo?.(0, 0);
    }
  }, [asked, area, wide, loaded, ready, newest]);

  function openNote(id: string) {
    if (!address.note) scrolled.current = window.scrollY;
    setNewest(null);
    address.openNote(id);
  }

  function write() {
    holdKeyboard();
    const fresh = changes.start({ area_id: openArea?.id ?? null });
    scrolled.current = window.scrollY;
    setNewest(fresh.id);
    address.openNote(fresh.id);
  }

  function removeNote(id: string) {
    close();
    changes.removeNote(id, () => openNote(id));
    address.closeNote();
  }

  async function togglePin(one: NoteDraft, pinned: boolean) {
    await changes.place(one, { pinned }).then(
      () => pushToast({ message: pinned ? "Nota fijada" : "Ya no está fijada", type: "success" }),
      () => undefined,
    );
  }

  function body(content: Panel) {
    switch (content.show) {
      case "new":
        return (
          <AreaForm
            onSave={async (fields) => {
              const saved = await changes.createArea(fields);
              close();
              address.openArea(saved.id);
            }}
          />
        );
      case "area": {
        const { area: one } = content;
        return (
          <AreaForm
            area={one}
            noteCount={notes?.filter(inArea(one.id)).length}
            onSave={async (fields) => {
              await changes.editArea(one, fields);
              close();
            }}
            onRemove={() => {
              close();
              changes.removeArea(one, () => address.openArea(one.id));
              address.closeArea();
            }}
          />
        );
      }
      case "move": {
        const { draft: one } = content;
        return (
          <MoveForm
            place={content.place}
            areas={areas}
            notes={notes ?? []}
            onSave={async (fields) => {
              await changes.place(one, fields);
              close();
            }}
            onRemove={() => removeNote(one.id)}
          />
        );
      }
    }
  }

  const content = panel ?? last;
  const empty = notes?.length === 0 && areas.length === 0;
  const twoSides = !empty || noteId !== null;
  const edit = openArea ? () => setPanel({ show: "area", area: openArea }) : undefined;
  return (
    <>
      <div
        ref={root}
        className="grid grid-cols-1 items-start gap-x-5 gap-y-4 md:grid-cols-[15rem_minmax(0,1fr)] lg:grid-cols-[minmax(16rem,22.5rem)_minmax(0,1fr)] lg:gap-x-8"
      >
        <div
          className={`note-index flex min-w-0 flex-col gap-4 ${twoSides ? "" : "md:col-span-2"} ${
            asked ? "max-md:hidden" : ""
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
            {area ? (
              <button
                type="button"
                aria-label="Volver a Notas"
                onClick={address.closeArea}
                className="hub-press -ml-3 -mr-2 flex h-11 w-11 flex-none items-center justify-center text-[1.375rem] text-brand"
              >
                <IconChevronLeft />
              </button>
            ) : null}
            <h1
              ref={heading}
              tabIndex={-1}
              className={`font-bold tracking-tight outline-none [overflow-wrap:anywhere] ${
                area ? "min-w-0 flex-1 text-[1.375rem] leading-7 lg:text-[1.75rem] lg:leading-9" : "flex-none text-[1.75rem] leading-9"
              }`}
            >
              {area ? areaName : "Notas"}
            </h1>
            {area ? (
              <>
                {edit ? (
                  <button
                    type="button"
                    aria-label="Editar el área"
                    onClick={edit}
                    className="hub-press flex h-11 w-11 flex-none items-center justify-center text-[1.75rem] text-text-muted"
                  >
                    <IconDotsThree />
                  </button>
                ) : null}
                <button
                  type="button"
                  aria-label="Nueva nota en esta área"
                  onClick={write}
                  className="hub-press flex h-11 w-11 flex-none items-center justify-center rounded-full bg-brand-tint text-lg text-brand"
                >
                  <IconPlus />
                </button>
              </>
            ) : (
              <AddButton tour="notes.create" onClick={write}>Nueva nota</AddButton>
            )}
          </div>
          {!notes ? (
            query.isError ? (
              <LoadError onRetry={query.retry} />
            ) : (
              <div aria-busy="true" aria-label="Cargando tus notas" role="status" className="flex flex-col gap-4">
                <div className="h-11 animate-pulse rounded-xl bg-surface-sunken" />
                <div className="h-64 animate-pulse rounded-[20px] bg-surface-sunken" />
              </div>
            )
          ) : empty ? (
            <>
              <Notice title="Tu primera nota">
                <p className="text-text-muted">
                  Apuntes, ideas y recetas en un solo sitio. Las áreas las creas cuando las necesites.
                </p>
                <Button type="button" onClick={write} className="hub-press mt-1.5 w-full max-w-80 !rounded-xl">
                  Escribir una nota
                </Button>
                <button
                  type="button"
                  data-tour="notes.area"
                  onClick={() => setPanel({ show: "new" })}
                  className="hub-press px-2 font-semibold text-brand"
                >
                  Nueva área
                </button>
              </Notice>
            </>
          ) : (
            <NoteIndex
              key={area ?? ""}
              notes={notes}
              areas={areas}
              area={area}
              areaName={areaName}
              timeZone={timeZone}
              openId={wide ? noteId : null}
              onOpen={openNote}
              onArea={address.openArea}
              onNewArea={() => setPanel({ show: "new" })}
            />
          )}
        </div>
        {!notes || !noteId ? (
          notes && !empty && wide ? (
            <Notice title="Escoge una nota" />
          ) : null
        ) : draft && place ? (
          <NoteView
            key={draft.id}
            draft={draft}
            name={row ? noteName(row) : "Nota nueva"}
            area={noteArea}
            place={place}
            isNew={draft.id === newest}
            sectionRef={section}
            onBack={address.closeNote}
            onPin={() => void togglePin(draft, !place.pinned)}
            onMove={() => setPanel({ show: "move", draft, place })}
            onRemove={() => removeNote(draft.id)}
            onChoose={() => setPutOff(null)}
          />
        ) : (
          <section ref={section} tabIndex={-1} aria-label="Nota" className="outline-none">
            <h1 className="sr-only md:hidden">Nota</h1>
            {gone ? (
              <Notice title="Esta nota ya no está">
                <Button type="button" variant="secondary" onClick={address.closeNote} className="hub-press !rounded-xl">
                  Volver a Notas
                </Button>
              </Notice>
            ) : failed ? (
              <LoadError onRetry={retry} />
            ) : (
              <div role="status" aria-label="Cargando la nota" className="h-80 animate-pulse rounded-[20px] bg-surface-sunken" />
            )}
          </section>
        )}
      </div>
      <Sheet animated side open={panel !== null} onClose={close} title={content ? TITLE[content.show] : ""}>
        {content ? (
          <div key={`${content.show}:${content.show === "area" ? content.area.id : content.show === "move" ? content.draft.id : ""}`}>
            {body(content)}
          </div>
        ) : null}
      </Sheet>
      <Sheet
        animated
        side
        open={choosing}
        onClose={() => setPutOff(draft ?? null)}
        title={lastChoice?.other === null ? "Esta nota se borró" : "Hay otra versión"}
      >
        {lastChoice ? (
          <VersionChoice
            draft={lastChoice}
            timeZone={timeZone}
            onMine={() => lastChoice.keepMine()}
            onOther={() => {
              if (lastChoice.other) return lastChoice.takeOther();
              changes.forget(lastChoice.id);
              address.closeNote();
            }}
            onApart={() => openNote(changes.saveApart(lastChoice).id)}
          />
        ) : null}
      </Sheet>
      <Sheet animated open={guard.asking} onClose={guard.stay} title="Hay una nota sin guardar">
        <p className="text-sm text-text-muted">Si sales ahora, se pierde lo último que escribiste.</p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={guard.stay}>Seguir aquí</Button>
          <Button type="button" variant="danger" onClick={guard.leave}>Salir sin guardar</Button>
        </div>
      </Sheet>
    </>
  );
}

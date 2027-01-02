"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { AddButton } from "@/components/ui/AddButton";
import { Button } from "@/components/ui/Button";
import {
  IconCopy, IconFilePlus, IconFolder, IconNote, IconStar, IconTrash,
} from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { Sheet } from "@/components/ui/Sheet";
import { useLeaveGuard } from "@/lib/leaveGuard";
import type { NoteDraft } from "@/lib/notes/draft";
import type { Area, NoteRow, Place } from "@/lib/notes/notes";
import { pushToast } from "@/lib/toast";
import { useMediaQuery } from "@/lib/useMediaQuery";

import { ActionMenu, type Menu } from "./ActionMenu";
import { AreaForm, VersionChoice } from "./NoteForms";
import { MovePage, SearchPages } from "./PagePicker";
import { PageTree } from "./PageTree";
import { PageView } from "./PageView";
import { TrashList } from "./TrashList";
import { useNoteChanges, useNoteDraft, useNotes, useNoteStore, useSaveOnLeaving } from "./useNotes";
import { useNotesAddress } from "./useNotesAddress";

import "./notes.css";

type Panel =
  | { show: "search" }
  | { show: "trash" }
  | { show: "new" }
  | { show: "area"; area: Area }
  | { show: "move"; id: string };

const TITLE: Record<Panel["show"], string> = {
  search: "Buscar", trash: "Papelera", new: "Nueva área", area: "Editar el área", move: "Mover a",
};

/**
 * iOS opens the keyboard only for a focus that happens within the touch, and the
 * page to write on is not drawn yet. This field holds it until it is.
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

export function NotesHome({ timeZone }: { timeZone: string }) {
  const query = useNotes();
  const changes = useNoteChanges();
  const store = useNoteStore();
  useSaveOnLeaving();
  const address = useNotesAddress();
  const wide = useMediaQuery("(min-width: 768px)", false);
  const touch = useMediaQuery("(max-width: 767px), (pointer: coarse)", false);

  const { tree, areas = [] } = query.data ?? {};

  // Beside the tree there is always a page. The one first shown stays, even if
  // writing on another screen changes which one is first.
  const [beside, setBeside] = useState<string | null>(null);
  const asked = address.note;
  let noteId = asked;
  if (!asked && wide && tree) {
    const kept = tree.get(beside);
    const first = kept ?? tree.notes.find(({ pinned }) => pinned) ??
      [...areas.map(({ id }) => id), null].flatMap((area) => tree.top(area))[0];
    noteId = first?.id ?? null;
    if (!kept && noteId) setBeside(noteId);
  }
  const { draft, gone, failed, retry } = useNoteDraft(tree ? noteId : null);
  const [newest, setNewest] = useState<string | null>(null);
  const row = tree?.get(noteId);
  const place: Place | undefined = row ?? draft?.placed;

  const [panel, setPanel] = useState<Panel | null>(null);
  /** What is leaving the screen stays drawn until it has. */
  const [last, setLast] = useState<Panel | null>(null);
  if (panel && panel !== last) setLast(panel);
  const close = () => setPanel(null);
  const [menu, setMenu] = useState<{ menu: Menu; anchor: DOMRect } | null>(null);

  /** The page whose question about versions was put off. */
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
  const before = useRef<{ note: string | null; wide: boolean } | undefined>(undefined);
  const loaded = tree !== undefined;
  const ready = draft !== undefined || gone || failed;
  useEffect(() => {
    if (!loaded) return;
    const was = before.current;
    if (asked && !ready) return;
    before.current = { note: asked, wide };
    // Turning the phone or resizing the window opens nothing.
    if (!was || was.wide !== wide || was.note === asked) return;
    if (!asked && !wide) {
      window.scrollTo?.(0, scrolled.current);
      const back = root.current?.querySelector<HTMLElement>(`[data-note="${CSS.escape(was.note!)}"]`);
      return (back ?? heading.current)?.focus({ preventScroll: true });
    }
    if (wide) root.current?.closest("main")?.scrollTo?.(0, 0);
    else window.scrollTo?.(0, 0);
    if (asked !== newest && !root.current?.querySelector(".note-index")?.contains(document.activeElement)) {
      section.current?.focus({ preventScroll: true });
    }
  }, [asked, wide, loaded, ready, newest]);

  /** Nothing else is opened until what is written here is saved. The last one asked for wins. */
  const turn = useRef(0);
  async function leaveTo(go: () => void) {
    const mine = ++turn.current;
    if ((await changes.canLeave(noteId)) && mine === turn.current) go();
  }
  function openPage(id: string) {
    close();
    if (id === asked) return;
    void leaveTo(() => {
      if (!address.note) scrolled.current = window.scrollY;
      setNewest(null);
      address.open(id);
    });
  }
  const goUp = (id: string | null) => void leaveTo(() => address.up(id));

  /** It was just created, and is opened at once to write on it. */
  function openNew(id: string) {
    holdKeyboard();
    if (!address.note) scrolled.current = window.scrollY;
    turn.current++;
    setNewest(id);
    address.open(id);
  }
  function write(to: Place) {
    if (draft?.state === "failed" || draft?.state === "changed") return void changes.canLeave(draft.id);
    openNew(changes.start(to).id);
  }

  async function remove(page: NoteRow) {
    const leaves = page.id === noteId || tree?.above(noteId).some(({ id }) => id === page.id);
    if (!(await changes.remove(page.id, () => openPage(page.id)))) return;
    if (leaves && asked) address.replace(page.parent_id);
  }

  async function duplicate(page: NoteRow) {
    const copy = await changes.duplicate(page.id);
    if (copy) openPage(copy);
  }

  const showMenu = (page: NoteRow, anchor: DOMRect) =>
    setMenu({
      anchor,
      menu: {
        title: "Opciones de la página",
        actions: [
          {
            label: page.pinned ? "Quitar de favoritas" : "Agregar a favoritas", Icon: IconStar,
            run: () => void changes.pin(page.id, !page.pinned),
          },
          {
            label: "Página nueva adentro", Icon: IconFilePlus,
            run: () => write({ parent_id: page.id, area_id: page.area_id }),
          },
          { label: "Duplicar", Icon: IconCopy, run: () => void duplicate(page) },
          { label: "Mover a", Icon: IconFolder, run: () => setPanel({ show: "move", id: page.id }) },
          { label: "Borrar", Icon: IconTrash, danger: true, run: () => void remove(page) },
        ],
      },
    });

  const openSearch = useCallback(() => setPanel({ show: "search" }), []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (!document.querySelector("[role=dialog]")) openSearch();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openSearch]);

  function body(content: Panel) {
    if (!tree) return null;
    switch (content.show) {
      case "search":
        return <SearchPages tree={tree} areas={areas} timeZone={timeZone} onOpen={openPage} />;
      case "trash":
        return (
          <TrashList
            timeZone={timeZone}
            onRestore={async (id) => {
              if (await changes.restore(id)) {
                pushToast({ message: "Página recuperada", type: "success", action: { label: "Abrir", run: () => openPage(id) } });
              }
            }}
            onRemove={changes.removeForever}
          />
        );
      case "new":
        return (
          <AreaForm
            onSave={async (fields) => {
              await changes.createArea(fields);
              close();
            }}
          />
        );
      case "area": {
        const { area } = content;
        const pages = tree.top(area.id).length;
        return (
          <AreaForm
            area={area}
            pages={pages}
            onSave={async (fields) => {
              await changes.editArea(area, fields);
              close();
            }}
            onRemove={() => {
              close();
              changes.removeArea(area, pages);
            }}
          />
        );
      }
      case "move": {
        const page = tree.get(content.id);
        return page ? (
          <MovePage
            page={page}
            tree={tree}
            areas={areas}
            onMove={async (to) => {
              const moved = await changes.move(page.id, to);
              if (moved) close();
              return moved;
            }}
          />
        ) : null;
      }
    }
  }

  const content = panel ?? last;
  const empty = tree?.notes.length === 0 && areas.length === 0;
  const twoSides = !empty || noteId !== null;
  const top = { parent_id: null, area_id: null };
  return (
    <>
      <div ref={root} data-two={twoSides || undefined} className="note-home">
        <div className={`note-index flex min-w-0 flex-col gap-2.5 ${asked ? "max-md:hidden" : ""}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 ref={heading} tabIndex={-1} className="flex-none text-[1.75rem] font-bold leading-9 tracking-tight outline-none md:text-[1.375rem]">
              Notas
            </h1>
            <AddButton tour="notes.create" label="Página nueva" onClick={() => write(top)}>Página</AddButton>
          </div>
          {!tree ? (
            query.isError ? (
              <LoadError onRetry={query.retry} />
            ) : (
              <div aria-busy="true" aria-label="Cargando tus páginas" role="status" className="flex flex-col gap-4">
                <div className="h-11 animate-pulse rounded-xl bg-surface-sunken" />
                <div className="h-64 animate-pulse rounded-xl bg-surface-sunken" />
              </div>
            )
          ) : empty && !noteId ? (
            <Notice title="Tu primera página">
              <p className="text-text-muted">
                Escribe, y usa / para agregar títulos, casillas, tablas u otra página adentro.
              </p>
              <Button type="button" onClick={() => write(top)} className="hub-press mt-1.5 w-full max-w-80 !rounded-xl">
                Crear una página
              </Button>
              <div className="flex flex-wrap justify-center">
                <button type="button" data-tour="notes.area" onClick={() => setPanel({ show: "new" })} className="hub-press min-h-11 px-3 font-semibold text-brand">
                  Nueva área
                </button>
                <button type="button" onClick={() => setPanel({ show: "trash" })} className="hub-press min-h-11 px-3 font-semibold text-brand">
                  Papelera
                </button>
              </div>
            </Notice>
          ) : (
            <PageTree
              tree={tree}
              areas={areas}
              openId={noteId}
              onOpen={openPage}
              onMenu={showMenu}
              onMove={(id, to) => void changes.move(id, to)}
              onSearch={openSearch}
              onNew={(area) => write({ parent_id: null, area_id: area })}
              onArea={(area) => setPanel({ show: "area", area })}
              onNewArea={() => setPanel({ show: "new" })}
              onTrash={() => setPanel({ show: "trash" })}
            />
          )}
        </div>
        {!tree || !noteId ? (
          tree && !empty && wide ? (
            <Notice title="Crea una página o escoge una" />
          ) : null
        ) : draft && place ? (
          <PageView
            key={draft.id}
            draft={draft}
            page={row}
            place={place}
            tree={tree}
            areas={areas}
            isNew={draft.id === newest}
            sectionRef={section}
            onUp={goUp}
            onOpen={openPage}
            onNew={openNew}
            onSearch={openSearch}
            onPin={(pinned) => void changes.pin(draft.id, pinned)}
            onMenu={(anchor) => row && showMenu(row, anchor)}
            onChoose={() => setPutOff(null)}
          />
        ) : (
          <section ref={section} tabIndex={-1} aria-label="Página" className="outline-none">
            <h1 className="sr-only md:hidden">Página</h1>
            {gone ? (
              <Notice title="Esta página ya no está">
                <p className="text-text-muted">Puede estar en la papelera.</p>
                <Button type="button" variant="secondary" onClick={() => address.replace(null)} className="hub-press !rounded-xl">
                  Volver a Notas
                </Button>
              </Notice>
            ) : failed ? (
              <LoadError onRetry={retry} />
            ) : (
              <div role="status" aria-label="Cargando la página" className="mx-auto h-80 max-w-[760px] animate-pulse rounded-[20px] bg-surface-sunken" />
            )}
          </section>
        )}
      </div>
      <ActionMenu
        menu={menu?.menu ?? null}
        anchor={menu?.anchor ?? null}
        touch={touch}
        onMenu={(next) => setMenu((now) => now && { ...now, menu: next })}
        onClose={() => setMenu(null)}
      />
      <Sheet
        animated
        side={content?.show !== "search"}
        tall={content?.show === "search" || content?.show === "move"}
        open={panel !== null}
        onClose={close}
        title={content ? TITLE[content.show] : ""}
      >
        {content ? <div key={content.show}>{body(content)}</div> : null}
      </Sheet>
      <Sheet
        animated
        side
        open={choosing}
        onClose={() => setPutOff(draft ?? null)}
        title={lastChoice?.other === null ? "Esta página se borró" : "Hay otra versión"}
      >
        {lastChoice ? (
          <VersionChoice
            draft={lastChoice}
            timeZone={timeZone}
            onMine={() => lastChoice.keepMine()}
            onOther={() => {
              if (lastChoice.other) return lastChoice.takeOther();
              changes.forget(lastChoice.id);
              address.replace(null);
            }}
            onApart={() => {
              const at = tree?.get(lastChoice.id);
              const { id } = changes.saveApart(lastChoice, at ?? lastChoice.placed);
              setNewest(null);
              address.open(id);
            }}
          />
        ) : null}
      </Sheet>
      <Sheet animated open={guard.asking} onClose={guard.stay} title="Hay una página sin guardar">
        <p className="text-sm text-text-muted">Si sales ahora, se pierde lo último que escribiste.</p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={guard.stay}>Seguir aquí</Button>
          <Button type="button" variant="danger" onClick={guard.leave}>Salir sin guardar</Button>
        </div>
      </Sheet>
    </>
  );
}

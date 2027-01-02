"use client";

import { createElement, useState } from "react";

import {
  IconChevronRight, IconDotsThree, IconFolder, IconPlus, IconSearch, IconTrash,
} from "@/components/ui/Icons";
import { areaIcon, NO_AREA, noteName, type Area, type NoteRow, type NoteTree } from "@/lib/notes/notes";

import { walk } from "./ActionMenu";
import { PageIcon } from "./PageIcon";
import type { Spot } from "./useNotes";

const OPEN_KEY = "orbit-notes-open";
/** How many of one level are drawn before asking for more. */
const STEP = 100;
const DRAGGED = "application/x-orbit-page";

type Side = "before" | "inside" | "after";

function savedOpen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

/** Which branches are open. They are remembered, and the way to the open page always is. */
function useBranches(tree: NoteTree, openId: string | null) {
  const [open, setOpen] = useState(savedOpen);
  const save = (next: Set<string>) => {
    setOpen(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify([...next].filter((id) => tree.get(id))));
    } catch {
      // Without a place to remember them, they last as long as the screen.
    }
  };
  const way = tree.above(openId).map(({ id }) => id).join();
  const [shown, setShown] = useState("");
  if (way !== shown) {
    setShown(way);
    if (way) setOpen(new Set([...open, ...way.split(",")]));
  }
  return {
    open,
    toggle(id: string, to = !open.has(id)) {
      const next = new Set(open);
      if (to) next.add(id);
      else next.delete(id);
      save(next);
    },
  };
}

const GHOST = "hub-press flex flex-none items-center justify-center text-lg text-text-muted";

export interface TreeActions {
  onOpen: (id: string) => void;
  onMenu: (page: NoteRow, anchor: DOMRect) => void;
  onMove: (id: string, to: Spot) => void;
}

interface LevelProps extends TreeActions {
  pages: NoteRow[];
  depth: number;
  tree: NoteTree;
  openId: string | null;
  branches: ReturnType<typeof useBranches>;
  drag: Drag;
}

/** The page being dragged, and where it would go. */
interface Drag {
  id: string | null;
  over: { id: string; side: Side } | null;
  set: (next: { id: string | null; over: Drag["over"] }) => void;
}

function Leaf({ page, ...level }: LevelProps & { page: NoteRow }) {
  const { depth, tree, openId, branches, drag, onOpen, onMenu, onMove } = level;
  const name = noteName(page);
  const inside = tree.inside(page.id);
  const isOpen = branches.open.has(page.id) && inside.length > 0;
  const side = drag.over?.id === page.id ? drag.over.side : undefined;

  const sideOf = (event: React.DragEvent<HTMLElement>): Side => {
    const { top, height } = event.currentTarget.getBoundingClientRect();
    const at = (event.clientY - top) / height;
    return at < 0.25 ? "before" : at > 0.75 ? "after" : "inside";
  };
  const fits = () =>
    drag.id !== null && drag.id !== page.id && !tree.above(page.id).some(({ id }) => id === drag.id);

  return (
    <li>
      <div
        data-side={side}
        data-current={page.id === openId || undefined}
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData(DRAGGED, page.id);
          event.dataTransfer.effectAllowed = "move";
          drag.set({ id: page.id, over: null });
        }}
        onDragEnd={() => drag.set({ id: null, over: null })}
        onDragOver={(event) => {
          if (!fits()) return;
          event.preventDefault();
          const next = sideOf(event);
          if (side !== next) drag.set({ id: drag.id, over: { id: page.id, side: next } });
        }}
        onDragLeave={() => side && drag.set({ id: drag.id, over: null })}
        onDrop={(event) => {
          if (!fits()) return;
          event.preventDefault();
          const where = sideOf(event);
          const id = drag.id!;
          drag.set({ id: null, over: null });
          // Under an open branch is the first place inside of it.
          if (where === "inside" || (where === "after" && isOpen)) {
            branches.toggle(page.id, true);
            return onMove(id, { parent_id: page.id, area_id: page.area_id, ...(where === "after" && { position: 0 }) });
          }
          const others = tree.siblings(page).filter((one) => one.id !== id);
          const at = others.findIndex((one) => one.id === page.id);
          onMove(id, {
            parent_id: page.parent_id, area_id: page.area_id, position: where === "before" ? at : at + 1,
          });
        }}
        style={{ paddingLeft: Math.min(depth * 16, 72) }}
        className="note-leaf"
      >
        {inside.length ? (
          <button
            type="button"
            aria-label={`${isOpen ? "Cerrar" : "Abrir"} ${name}`}
            aria-expanded={isOpen}
            onClick={() => branches.toggle(page.id)}
            className={`${GHOST} note-caret`}
          >
            <IconChevronRight className={`text-sm ${isOpen ? "rotate-90" : ""}`} />
          </button>
        ) : (
          <span aria-hidden="true" className="note-caret flex flex-none items-center justify-center">
            <i className="h-[5px] w-[5px] rounded-full bg-border" />
          </span>
        )}
        <button
          type="button"
          data-note={page.id}
          aria-current={page.id === openId ? "page" : undefined}
          onClick={() => onOpen(page.id)}
          onKeyDown={(event) => {
            const to = { ArrowRight: true, ArrowLeft: false }[event.key];
            if (to !== undefined && inside.length) branches.toggle(page.id, to);
          }}
          className="note-open"
        >
          <PageIcon icon={page.icon} className="text-lg text-text-muted" />
          <span className="truncate">{name}</span>
          {page.unsaved ? (
            <span className="h-2 w-2 flex-none rounded-full bg-danger">
              <span className="sr-only">Sin guardar</span>
            </span>
          ) : null}
        </button>
        <button
          type="button"
          aria-label={`Opciones de ${name}`}
          onClick={(event) => onMenu(page, event.currentTarget.getBoundingClientRect())}
          className={`${GHOST} note-more`}
        >
          <IconDotsThree />
        </button>
      </div>
      {isOpen ? <Level {...level} pages={inside} depth={depth + 1} /> : null}
    </li>
  );
}

function Level(props: LevelProps) {
  const [shown, setShown] = useState(STEP);
  const { pages } = props;
  // The open one is always among them.
  const last = Math.max(shown, pages.findIndex(({ id }) => id === props.openId) + 1);
  return (
    <ul>
      {pages.slice(0, last).map((page) => <Leaf key={page.id} {...props} page={page} />)}
      {pages.length > last ? (
        <li>
          <button
            type="button"
            onClick={() => setShown(last + STEP)}
            className="hub-press min-h-11 px-9 text-sm font-semibold text-brand"
          >
            Ver {Math.min(STEP, pages.length - last)} más
          </button>
        </li>
      ) : null}
    </ul>
  );
}

/** Every page where it is: the search, the favorites, each area and the trash. */
export function PageTree({
  tree,
  areas,
  openId,
  onSearch,
  onNew,
  onArea,
  onNewArea,
  onTrash,
  ...actions
}: TreeActions & {
  tree: NoteTree;
  areas: Area[];
  openId: string | null;
  onSearch: () => void;
  /** In that area, or in none. */
  onNew: (area: string | null) => void;
  onArea: (area: Area) => void;
  onNewArea: () => void;
  onTrash: () => void;
}) {
  const branches = useBranches(tree, openId);
  const [dragging, setDragging] = useState<Pick<Drag, "id" | "over">>({ id: null, over: null });
  const drag = { ...dragging, set: setDragging };
  const level = { tree, openId, branches, drag, depth: 0, ...actions };
  const favorites = tree.notes.filter(({ pinned }) => pinned);
  const loose = tree.top(null);
  const sections = [
    ...areas.map((area) => ({ area, id: area.id, name: area.name, pages: tree.top(area.id) })),
    ...(loose.length ? [{ area: undefined, id: NO_AREA, name: "Sin área", pages: loose }] : []),
  ];
  return (
    <nav
      aria-label="Páginas"
      onKeyDown={(event) => walk(event, ".note-open")}
      className="flex flex-col gap-1"
    >
      <button type="button" onClick={onSearch} className="note-find border border-border bg-surface">
        <IconSearch className="flex-none text-lg" />
        <span className="flex-1">Buscar</span>
        <kbd aria-hidden="true" className="font-sans text-xs max-md:hidden">Ctrl K</kbd>
      </button>
      {favorites.length ? (
        <section aria-label="Favoritas">
          <h2 className="note-group">Favoritas</h2>
          <ul>
            {favorites.map((page) => (
              <li key={page.id}>
                <div className="note-leaf pl-2.5">
                  <button type="button" data-favorite={page.id} onClick={() => actions.onOpen(page.id)} className="note-open">
                    <PageIcon icon={page.icon} className="text-lg text-text-muted" />
                    <span className="truncate">{noteName(page)}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Opciones de ${noteName(page)}`}
                    onClick={(event) => actions.onMenu(page, event.currentTarget.getBoundingClientRect())}
                    className={`${GHOST} note-more`}
                  >
                    <IconDotsThree />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {sections.map(({ area, id, name, pages }) => (
        <section key={id} aria-label={name}>
          <div
            data-side={drag.over?.id === id ? "inside" : undefined}
            onDragOver={(event) => {
              if (!drag.id) return;
              event.preventDefault();
              if (drag.over?.id !== id) drag.set({ id: drag.id, over: { id, side: "inside" } });
            }}
            onDragLeave={() => drag.set({ id: drag.id, over: null })}
            onDrop={(event) => {
              if (!drag.id) return;
              event.preventDefault();
              drag.set({ id: null, over: null });
              actions.onMove(drag.id, { parent_id: null, area_id: area?.id ?? null });
            }}
            className="note-group note-leaf"
          >
            {createElement(areaIcon(area), { className: "flex-none" })}
            <h2 className="min-w-0 flex-1 [overflow-wrap:anywhere]">{name}</h2>
            {area ? (
              <button type="button" aria-label={`Editar el área ${name}`} onClick={() => onArea(area)} className={`${GHOST} note-more`}>
                <IconDotsThree />
              </button>
            ) : null}
            <button
              type="button"
              aria-label={`Página nueva en ${name}`}
              onClick={() => onNew(area?.id ?? null)}
              className={`${GHOST} note-more`}
            >
              <IconPlus />
            </button>
          </div>
          {pages.length ? (
            <Level {...level} pages={pages} />
          ) : (
            <p className="py-1.5 pl-9 text-sm text-text-muted">Sin páginas</p>
          )}
        </section>
      ))}
      <div className="mt-4 flex flex-col">
        <button type="button" data-tour="notes.area" onClick={onNewArea} className="note-find hub-row">
          <IconFolder className="flex-none text-lg" />
          Nueva área
        </button>
        <button type="button" onClick={onTrash} className="note-find hub-row">
          <IconTrash className="flex-none text-lg" />
          Papelera
        </button>
      </div>
    </nav>
  );
}

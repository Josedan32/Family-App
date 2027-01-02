"use client";

import { createContext, useContext } from "react";

import type { Area, NoteTree } from "@/lib/notes/notes";

/** What the editor needs of the other pages. */
export interface Pages {
  tree: NoteTree;
  areas: Area[];
  open: (id: string) => void;
  /** Creates one inside of this, which writes its block. */
  startInside: () => string | null;
  isPage: (id: string) => boolean;
  /** Blocks of pages were taken away. `undo` brings them back while this text is on the screen. */
  onRemoved: (ids: string[], undo: (() => boolean)) => void;
  search: () => void;
}

export const PagesContext = createContext<Pages | null>(null);
export const usePages = () => useContext(PagesContext)!;

/** Opens the window to choose the icon of a callout. */
export const CalloutIconContext = createContext<(pos: number) => void>(() => undefined);

"use client";

import { useSyncExternalStore } from "react";

import { MODULES, type ModuleId } from "@/lib/modules";

export const TOUR_STORAGE_KEY = "fh-tour";

export interface Tour {
  /** Whose it is: a family shares devices. */
  user: string;
  modules: readonly ModuleId[];
  /** The module being shown. */
  at: number;
  /** They said they do not want to be asked about it again. */
  dismissed: boolean;
  /** On screen now. Never stored: a reload does not bring it back by itself. */
  running: boolean;
  /** Reached from the module after it, so it opens by its last step. */
  backwards: boolean;
  /** On its way from an address, or already at the module. */
  trip: "pending" | "arrived" | { from: string };
}

const KNOWN = new Set<unknown>(MODULES.map(({ id }) => id));
const listeners = new Set<() => void>();
/** `undefined` until the device has been asked. */
let tour: Tour | null | undefined;

function stored(): Tour | null {
  try {
    const { user, modules, at, dismissed } = JSON.parse(
      window.localStorage.getItem(TOUR_STORAGE_KEY) ?? "null",
    );
    if (typeof user !== "string" || !modules.every((id: unknown) => KNOWN.has(id))) return null;
    if (!modules[at]) return null;
    return { user, modules, at, dismissed: dismissed === true, running: false, backwards: false, trip: "pending" };
  } catch {
    // Private browsing, or not something this wrote.
    return null;
  }
}

export function readTour(): Tour | null {
  if (tour === undefined) tour = stored();
  return tour;
}

function write(next: Tour | null): void {
  tour = next;
  try {
    if (next) {
      const { user, modules, at, dismissed } = next;
      window.localStorage.setItem(TOUR_STORAGE_KEY, JSON.stringify({ user, modules, at, dismissed }));
    } else {
      window.localStorage.removeItem(TOUR_STORAGE_KEY);
    }
  } catch {
    // It works until the page is closed.
  }
  for (const listener of listeners) listener();
}

function change(changes: Partial<Tour>): void {
  const now = readTour();
  if (now) write({ ...now, ...changes });
}

export function startTour(user: string, modules: readonly ModuleId[]): void {
  if (!modules.length) return;
  write({ user, modules, at: 0, dismissed: false, running: true, backwards: false, trip: "pending" });
}

/** Stops it and remembers the module. */
export const leaveTour = () => change({ running: false });

export const resumeTour = () => 
  change({ running: true, dismissed: false, backwards: false, trip: "pending" });

export const dismissTour = () => change({ dismissed: true, running: false });

/** After the last module there is nothing left to remember. */
export function nextModule(): void {
  const now = readTour();
  if (!now) return;
  if (now.at + 1 < now.modules.length) change({ at: now.at + 1, backwards: false, trip: "pending" });
  else write(null);
}

export function previousModule(): void {
  const now = readTour();
  if (now && now.at > 0) change({ at: now.at - 1, backwards: true, trip: "pending" });
}

export const travelFrom = (path: string) => change({ trip: { from: path } });

export function arrive(): void {
  if (readTour()?.trip !== "arrived") change({ trip: "arrived" });
}

/**
 * What to do from where the member is. Away from a module they had reached,
 * they left by themselves; anywhere new while travelling, the module sent them
 * away and going again would never end.
 */
export function moveOf(
  { modules, at, trip }: Tour,
  tab: ModuleId | null,
  path: string,
): "show" | "go" | "wait" | "leave" | "skip" {
  if (tab === modules[at]) return "show";
  if (trip === "pending") return "go";
  if (trip === "arrived") return "leave";
  return trip.from === path ? "wait" : "skip";
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** This person's tour on this device, if there is one. */
export function useTour(user: string): Tour | null {
  const now = useSyncExternalStore(subscribe, readTour, () => null);
  return now?.user === user ? now : null;
}

/** What a reload does. For tests. */
export function resetTourMemory(): void {
  tour = undefined;
}

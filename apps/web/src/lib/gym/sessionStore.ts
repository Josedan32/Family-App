import { useSyncExternalStore } from "react";

import {
  fromApi, oneRepMaxes, toBody, type ApiSession, type GymRecord, type OneRepMax,
  type SessionBody, type TrainedSession,
} from "./session";
import type { WeightUnit } from "./weight";

/**
 * The sessions this device is working on, by member. Every change is written to
 * localStorage before anything else happens, so a closed tab or a phone without
 * signal loses nothing. Once a finished session is confirmed it leaves the
 * device, and logging out clears them all.
 */

const PREFIX = "fh:gym:";

/** Why it is not being sent until somebody decides something. */
export type Problem =
  /** Another screen saved after what is known here. */
  | "changed"
  /** Another screen deleted it. */
  | "gone"
  /** Another one is open somewhere else. */
  | "in_progress"
  /** The API does not take it as it is. */
  | "rejected";

export interface Entry {
  /** The last one known; 0 when it was never saved. */
  revision: number;
  session: TrainedSession;
  /** Changed since the API last confirmed it. */
  dirty: boolean;
  /** Sent, and its answer unknown: it goes again as it was before anything newer. */
  sent: SessionBody | null;
  problem: Problem | null;
  /** As of the last answer of the API, which works them out. */
  records: GymRecord[];
  maxes: OneRepMax[];
  /** When the rest in course ends, in milliseconds. */
  restUntil: number | null;
}

/** What is on screen. The browser's own copy mirrors it, and may refuse to. */
const loaded = new Map<string, Entry>();
const listeners = new Set<() => void>();
let version = 0;
let hydrated = false;

const keyOf = (userId: string, id: string) => `${PREFIX}${userId}:${id}`;

function parse(text: string | null): Entry | null {
  try {
    const entry = JSON.parse(text ?? "null") as Entry | null;
    return entry?.session?.id && Array.isArray(entry.session.lines) ? entry : null;
  } catch {
    return null;
  }
}

function storedKeys(): string[] {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(PREFIX));
  } catch {
    return [];
  }
}

function hydrate() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  for (const key of storedKeys()) {
    const entry = parse(localStorage.getItem(key));
    if (entry) loaded.set(key, entry);
  }
}

function changed() {
  version += 1;
  for (const listener of listeners) listener();
}

export const isPending = (entry: Entry) => entry.dirty || entry.sent !== null;

function write(key: string, entry: Entry) {
  loaded.set(key, entry);
  try {
    if (entry.session.finishedAt && !isPending(entry)) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // Full, or private browsing: it still lives while the page does.
  }
  changed();
}

// Another tab wrote, or logged out.
if (typeof window !== "undefined") {
  window.addEventListener("storage", ({ key, newValue }) => {
    if (key !== null && !key.startsWith(PREFIX)) return;
    hydrate();
    if (key === null) loaded.clear();
    else {
      const entry = parse(newValue);
      if (entry) loaded.set(key, entry);
      else loaded.delete(key);
    }
    changed();
  });
}

export function readEntry(userId: string, id: string): Entry | undefined {
  hydrate();
  return loaded.get(keyOf(userId, id));
}

/** Oldest first, which is also the order in which they must be sent. */
export function entriesOf(userId: string): Entry[] {
  hydrate();
  return [...loaded]
    .filter(([key]) => key.startsWith(keyOf(userId, "")))
    .map(([, entry]) => entry)
    .sort((a, b) => a.session.startedAt.localeCompare(b.session.startedAt));
}

/** Does nothing when it is no longer here: whoever answers late must not bring it back. */
export function updateEntry(userId: string, id: string, change: (entry: Entry) => Entry): void {
  const entry = readEntry(userId, id);
  if (!entry) return;
  const next = change(entry);
  if (next !== entry) write(keyOf(userId, id), next);
}

export function start(userId: string, session: TrainedSession): void {
  hydrate();
  write(keyOf(userId, session.id), {
    revision: 0, session, dirty: true, sent: null, problem: null, records: [], maxes: [],
    restUntil: null,
  });
}

/** Brings one of the API to this device. */
export function adopt(userId: string, answer: ApiSession): void {
  hydrate();
  write(keyOf(userId, answer.id), {
    revision: answer.revision, session: fromApi(answer), dirty: false, sent: null, problem: null,
    records: answer.records, maxes: oneRepMaxes(answer), restUntil: null,
  });
}

export function edit(
  userId: string, id: string, change: (session: TrainedSession) => TrainedSession,
): void {
  updateEntry(userId, id, (entry) => {
    const session = change(entry.session);
    if (session === entry.session) return entry;
    return {
      ...entry, session, dirty: true, problem: entry.problem === "rejected" ? null : entry.problem,
    };
  });
}

export function rest(userId: string, id: string, until: number | null): void {
  updateEntry(userId, id, (entry) => ({ ...entry, restUntil: until }));
}

export function startRest(userId: string, id: string, seconds: number): void {
  rest(userId, id, Date.now() + seconds * 1000);
}

export function dropEntry(userId: string, id: string): void {
  const key = keyOf(userId, id);
  hydrate();
  if (!loaded.delete(key)) return;
  try {
    localStorage.removeItem(key);
  } catch {
    // It was never there.
  }
  changed();
}

/** Whether anything on this device has not reached the API, of anyone. */
export function hasUnsent(): boolean {
  hydrate();
  return [...loaded.values()].some(isPending);
}

/** On logging out: the next person on this browser must find nothing. */
export function clearGymStorage(): void {
  loaded.clear();
  for (const key of storedKeys()) localStorage.removeItem(key);
  changed();
}

/** As if the page had just opened. For tests. */
export function forgetLoaded(): void {
  loaded.clear();
  hydrated = false;
}

const unitKey = (userId: string) => keyOf(userId, "unit");

/** For a page that opens without signal: 60 must not turn from kg into lb. */
export function rememberUnit(userId: string, unit: WeightUnit): void {
  try {
    localStorage.setItem(unitKey(userId), unit);
  } catch {
    // It will be asked for again.
  }
}

export function rememberedUnit(userId: string): WeightUnit | null {
  try {
    const unit = localStorage.getItem(unitKey(userId));
    return unit === "lb" || unit === "kg" ? unit : null;
  } catch {
    return null;
  }
}

export const bodyText = (session: TrainedSession) => JSON.stringify(toBody(session));

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Changes with every write; null on the server and while the page wakes up. */
export function useGymStore(): number | null {
  return useSyncExternalStore<number | null>(subscribe, () => version, () => null);
}

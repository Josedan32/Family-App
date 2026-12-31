import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

import { absorb, oneRepMaxes, toBody, type ApiSession, type SessionBody } from "./session";
import {
  adopt, bodyText, dropEntry, entriesOf, isPending, readEntry, updateEntry, type Problem,
} from "./sessionStore";

const SESSIONS = "/me/hub/gym/sessions";
/** The API's free host takes about a minute to wake up. */
const TIMEOUT_MS = 75_000;

/** Quiet: the page itself says whether it was saved. */
async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), TIMEOUT_MS);
  try {
    return await clientFetch<T>(`${SESSIONS}${path}`, { ...init, signal: limit.signal }, { quiet: true });
  } finally {
    clearTimeout(timer);
  }
}

export const fetchActive = () => call<ApiSession | null>("/active");
export const fetchSession = (id: string) => call<ApiSession>(`/${id}`);

let last: Promise<unknown> = Promise.resolve();

/** One thing at a time, in every tab: two saves at once would look like two screens. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  const turn = last.then(() => (locks ? (locks.request("fh-gym", work) as Promise<T>) : work()));
  last = turn.catch(() => undefined);
  return turn;
}

function problemOf(error: ApiError): Problem | null {
  if (error.type === "session_changed") return "changed";
  if (error.type === "session_in_progress") return "in_progress";
  if (error.status === 404) return "gone";
  return error.status === 422 ? "rejected" : null;
}

/** False when nobody answered: it stays here for later. */
async function send(userId: string, id: string): Promise<boolean> {
  for (;;) {
    const entry = readEntry(userId, id);
    if (!entry || !isPending(entry) || (entry.problem && entry.problem !== "in_progress")) return true;
    const body: SessionBody = entry.sent ?? toBody(entry.session);
    updateEntry(userId, id, (now) => ({ ...now, sent: body }));
    let answer: ApiSession;
    try {
      answer = await call<ApiSession>(`/${id}`, {
        method: "PUT", body: JSON.stringify({ ...body, revision: entry.revision }),
      });
    } catch (error) {
      const problem = error instanceof ApiError ? problemOf(error) : null;
      if (!problem) return false;
      updateEntry(userId, id, (now) => ({ ...now, sent: null, dirty: true, problem }));
      return true;
    }
    updateEntry(userId, id, (now) => {
      const session = absorb(now.session, answer);
      return {
        ...now, session, sent: null, problem: null, revision: answer.revision,
        records: answer.records, maxes: oneRepMaxes(answer),
        dirty: bodyText(session) !== JSON.stringify(body),
      };
    });
  }
}

/** Sends everything that is waiting. False when the API could not be reached. */
export function syncAll(userId: string): Promise<boolean> {
  return inTurn(async () => {
    for (const { session } of entriesOf(userId)) {
      if (!(await send(userId, session.id))) return false;
    }
    return true;
  });
}

const isGone = (error: unknown) => error instanceof ApiError && error.status === 404;

/** What this device has goes over what the other screen saved. */
export async function keepMine(userId: string, id: string): Promise<void> {
  await inTurn(async () => {
    const revision = await fetchSession(id).then(
      (theirs) => theirs.revision,
      (error) => {
        if (isGone(error)) return 0;
        throw error;
      },
    );
    updateEntry(userId, id, (entry) => ({ ...entry, revision, sent: null, dirty: true, problem: null }));
  });
  await syncAll(userId);
}

/** What the other screen saved goes over what this device has. */
export function takeTheirs(userId: string, id: string): Promise<void> {
  return inTurn(async () => {
    try {
      adopt(userId, await fetchSession(id));
    } catch (error) {
      if (!isGone(error)) throw error;
      dropEntry(userId, id);
    }
  });
}

/** Brings what another screen saved, only while there is nothing unsent here. */
export function refresh(userId: string, id: string): Promise<void> {
  const isClean = () => {
    const entry = readEntry(userId, id);
    return entry !== undefined && !isPending(entry) && !entry.problem;
  };
  return inTurn(async () => {
    if (!isClean()) return;
    try {
      const theirs = await fetchSession(id);
      if (isClean() && theirs.revision > readEntry(userId, id)!.revision) adopt(userId, theirs);
    } catch (error) {
      if (isGone(error) && isClean()) dropEntry(userId, id);
    }
  });
}

export function removeSession(userId: string, id: string): Promise<void> {
  return inTurn(async () => {
    const entry = readEntry(userId, id);
    const neverLeft = entry?.revision === 0 && entry.sent === null;
    if (!neverLeft) {
      try {
        await call<void>(`/${id}`, { method: "DELETE" });
      } catch (error) {
        if (!isGone(error)) throw error;
      }
    }
    dropEntry(userId, id);
  });
}

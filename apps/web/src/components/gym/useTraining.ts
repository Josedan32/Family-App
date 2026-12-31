import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import type { Routine } from "@/lib/gym/routineDraft";
import { fromApi, startFree, startRoutine, type TrainedSession } from "@/lib/gym/session";
import { entriesOf, readEntry, start, useGymStore } from "@/lib/gym/sessionStore";

import { useGymUser } from "./gymUser";
import { useActiveSession } from "./useGym";
import { newId } from "@/lib/newId";

export const sessionHref = (id: string) => `/personal/gym/sesion/${id}`;

const openHere = (userId: string) =>
  entriesOf(userId).find(({ session }) => !session.finishedAt)?.session;

/** The one to go on with: this device's first, which may not have been sent. */
function useOpenSession(): TrainedSession | null {
  const userId = useGymUser();
  const ready = useGymStore() !== null;
  const active = useActiveSession();
  if (!ready) return null;
  const mine = openHere(userId);
  if (mine) return mine;
  // Finished here and not sent yet: for the API it is still open.
  return active.data && !readEntry(userId, active.data.id) ? fromApi(active.data) : null;
}

/** The training that is open, or how to begin one. Never two at once. */
export function useTraining() {
  const router = useRouter();
  const userId = useGymUser();
  const open = useOpenSession();
  // Its id is known beforehand, so its page is already here when the signal is not.
  const [nextId] = useState(() => newId());
  useEffect(() => router.prefetch(sessionHref(nextId)), [router, nextId]);

  function begin(session: TrainedSession) {
    // A second touch comes before the page knows of the first one.
    const mine = openHere(userId);
    if (!mine) start(userId, session);
    router.push(sessionHref((mine ?? session).id));
  }
  return {
    open,
    begin: (routine: Routine) => begin(startRoutine(nextId, routine, new Date())),
    beginFree: () => begin(startFree(nextId, new Date())),
  };
}

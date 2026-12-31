"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { entriesOf, isPending, subscribe } from "@/lib/gym/sessionStore";
import { refresh, syncAll } from "@/lib/gym/sessionSync";

import { GymUser } from "./gymUser";
import { KEYS } from "./useGym";

/** So a weight typed digit by digit goes once. */
const PAUSE_MS = 700;
const FIRST_RETRY_MS = 5_000;
const LAST_RETRY_MS = 60_000;

/**
 * Sends the gym sessions of this device, whatever page is open: on opening it,
 * after each change, and when the signal or the page comes back.
 */
export function GymSync({ userId, children }: { userId: string; children: React.ReactNode }) {
  const client = useQueryClient();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retry = FIRST_RETRY_MS;
    let running = false;
    let stopped = false;

    const pending = () => entriesOf(userId).filter(isPending);
    const sendable = () => pending().some((entry) => !entry.problem);
    const plan = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => void run(), ms);
    };

    async function run() {
      clearTimeout(timer);
      if (running || stopped) return;
      running = true;
      const before = pending();
      const reached = await syncAll(userId);
      running = false;
      if (stopped) return;
      const left = new Set(pending().map(({ session }) => session.id));
      const confirmed = before.filter(({ session }) => !left.has(session.id));
      if (confirmed.length) void client.invalidateQueries({ queryKey: KEYS.sessions });
      // What was lifted is now the last time of its exercises.
      if (confirmed.some(({ session }) => session.finishedAt)) {
        void client.invalidateQueries({ queryKey: KEYS.routines });
        void client.invalidateQueries({ queryKey: KEYS.progress });
      }
      if (reached) retry = FIRST_RETRY_MS;
      if (!sendable()) return;
      plan(reached ? PAUSE_MS : retry);
      if (!reached) retry = Math.min(retry * 2, LAST_RETRY_MS);
    }

    async function wake() {
      await run();
      for (const { session } of entriesOf(userId)) {
        if (!stopped && !session.finishedAt) await refresh(userId, session.id);
      }
    }

    const onVisible = () => {
      if (document.visibilityState === "visible") void wake();
    };
    // Its own writes arrive here too, and those are not changes to send.
    const unsubscribe = subscribe(() => {
      if (!running && sendable()) plan(PAUSE_MS);
    });
    const onOnline = () => void wake();
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    void wake();
    return () => {
      stopped = true;
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [client, userId]);

  return <GymUser.Provider value={userId}>{children}</GymUser.Provider>;
}

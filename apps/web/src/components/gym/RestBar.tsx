"use client";

import { useEffect, useRef, useState } from "react";

import { clockText, secondsLeft } from "@/lib/gym/rest";

const TICK_MS = 250;
const BUZZ = [200, 100, 200];
const BUTTON = "hub-press min-h-11 flex-none rounded-full px-4 text-sm font-semibold";

/** How long until the next set. It reads the clock, so a locked phone does not delay it. */
export function RestBar({
  until,
  onAdd,
  onClose,
}: {
  until: number;
  onAdd: () => void;
  onClose: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const left = secondsLeft(until, now);
  const over = left === 0;

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = over ? undefined : setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [over, until]);

  const counting = useRef(false);
  useEffect(() => {
    // Not for one that was already over when the page opened.
    if (over && counting.current) navigator.vibrate?.(BUZZ);
    counting.current = !over;
  }, [over]);

  return (
    <div
      className={`flex min-h-14 items-center gap-2 rounded-2xl border px-3 py-1.5 shadow-lg ${
        over ? "border-brand bg-brand text-brand-contrast" : "border-border bg-surface"
      }`}
    >
      <p className="min-w-0 flex-1 text-sm font-medium">
        <span role="status">{over ? "Descanso terminado" : "Descanso"}</span>
        {over ? null : (
          <span role="timer" className="tabular ml-2 text-[1.375rem] font-bold">
            {clockText(left)}
          </span>
        )}
      </p>
      {over ? (
        <button type="button" onClick={onClose} className={`${BUTTON} bg-surface text-brand`}>
          Listo
        </button>
      ) : (
        <>
          <button
            type="button"
            aria-label="Sumar 15 segundos"
            onClick={onAdd}
            className={`${BUTTON} bg-brand-tint text-brand`}
          >
            +15 s
          </button>
          <button type="button" onClick={onClose} className={`${BUTTON} bg-brand-tint text-brand`}>
            Saltar
          </button>
        </>
      )}
    </div>
  );
}

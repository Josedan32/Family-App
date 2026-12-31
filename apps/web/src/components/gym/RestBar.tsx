"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

import { IconPause, IconPlay, IconRestart } from "@/components/ui/Icons";
import { addTime, clockText, pause, resume, run, secondsLeft, stop, type Rest } from "@/lib/gym/rest";

const TICK_MS = 250;
const BUZZ = [200, 100, 200];
const TEXT_BUTTON =
  "hub-press tabular min-h-11 flex-none rounded-full bg-brand-tint px-3 text-sm font-semibold text-brand";
const ICON_BUTTON =
  "hub-press flex h-11 w-11 flex-none items-center justify-center rounded-full bg-brand-tint text-lg text-brand";

function watchClock(tick: () => void) {
  const timer = setInterval(tick, TICK_MS);
  document.addEventListener("visibilitychange", tick);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", tick);
  };
}
const watchNothing = () => () => undefined;

/** From the clock and its end, so a locked phone does not delay it. Null when it is not running. */
function useSecondsLeft(until: number | null): number | null {
  return useSyncExternalStore(
    until === null ? watchNothing : watchClock,
    () => (until === null ? null : secondsLeft(until, Date.now())),
    () => null,
  );
}

type Step = (rest: Rest | null, now: number) => Rest | null;

/** The timer between sets: always at hand, started by marking a set or by hand. */
export function RestBar({
  rest, seconds, lineId, onRest, onChoose,
}: {
  rest: Rest | null;
  /** What it lasts when it is started by hand. */
  seconds: number;
  lineId: string | null;
  onRest: (step: Step) => void;
  onChoose: () => void;
}) {
  const left = useSecondsLeft(rest?.until ?? null);
  const paused = rest?.left ?? null;
  const over = left === 0;
  const running = left !== null && !over;
  const shown = clockText(left ?? paused ?? seconds);
  const change = (step: (rest: Rest, now: number) => Rest) =>
    onRest((before, now) => before && step(before, now));

  const counting = useRef(false);
  useEffect(() => {
    // Not for one that was already over when the page opened.
    if (over && counting.current) navigator.vibrate?.(BUZZ);
    counting.current = running;
  }, [over, running]);

  const restart = (
    <button
      type="button"
      aria-label="Reiniciar"
      onClick={() => change((before, now) => run(before.seconds, now, before.lineId))}
      className={ICON_BUTTON}
    >
      <IconRestart />
    </button>
  );
  const skip = () => change(stop);

  // Waiting to be started it takes a corner, not the width of the page.
  const idle = !over && !running && paused === null;
  return (
    <div
      className={`flex min-h-16 items-center gap-1.5 rounded-2xl border px-2 py-1.5 shadow-lg ${
        idle ? "ml-auto w-fit min-w-[14rem]" : ""
      } ${over ? "border-brand bg-brand text-brand-contrast" : "hub-glass border-border"}`}
    >
      <p role="status" className={over ? "min-w-0 flex-1 px-1 text-sm font-semibold" : "sr-only"}>
        {over ? "Descanso terminado" : ""}
      </p>
      {over ? (
        <>
          {restart}
          <button type="button" onClick={skip} className={TEXT_BUTTON}>
            Listo
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            aria-label={`Cambiar el descanso, ${clockText(seconds)}`}
            onClick={onChoose}
            className="hub-press flex min-h-12 min-w-0 flex-1 flex-col items-start justify-center rounded-xl px-1.5 text-left"
          >
            <span className="text-xs text-text-muted">{paused === null ? "Descanso" : "En pausa"}</span>
            <span
              role="timer"
              className="tabular text-[1.375rem] font-bold leading-6 underline decoration-dotted decoration-1 underline-offset-4"
            >
              {shown}
            </span>
          </button>
          {running || paused !== null ? (
            <div className="tonal-in flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Sumar 15 segundos"
                onClick={() => change((before) => addTime(before, 15))}
                className={TEXT_BUTTON}
              >
                +15 s
              </button>
              <button
                type="button"
                aria-label={running ? "Pausar" : "Seguir"}
                onClick={() => change(running ? pause : resume)}
                className={ICON_BUTTON}
              >
                {running ? <IconPause /> : <IconPlay />}
              </button>
              {restart}
              <button type="button" onClick={skip} className={TEXT_BUTTON}>
                Saltar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onRest((_, now) => run(seconds, now, lineId))}
              className={`${TEXT_BUTTON} flex items-center gap-1.5`}
            >
              <IconPlay />
              Iniciar
            </button>
          )}
        </>
      )}
    </div>
  );
}

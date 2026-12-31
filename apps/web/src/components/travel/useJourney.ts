import { useEffect, useMemo, useState } from "react";

import { journeySteps, stepMs, WISHES_MS, type Place } from "@/lib/travel/places";
import { useMediaQuery } from "@/lib/useMediaQuery";

/** Of a step, what the line takes to get there. The rest, the country is painted. */
const TRAVELLING = 0.6;
/** Steps shorter than this overlap the change of color: countries turn at once. */
const HURRIED_MS = 700;
const TICK_MS = 50;
const PLAYED = "fh-travel-journey";

/** Storage may be closed to the page: then it plays by itself on every visit. */
function played(): boolean {
  try {
    return sessionStorage.getItem(PLAYED) !== null;
  } catch {
    return false;
  }
}
function rememberPlayed() {
  try {
    sessionStorage.setItem(PLAYED, "1");
  } catch {}
}

/**
 * Plays the visits in order of year, and the wishes at the end. By the clock and
 * not by counting steps, so it lasts the same on a slow phone.
 */
export function useJourney(places: Place[]) {
  const still = useMediaQuery("(prefers-reduced-motion: reduce)", false);
  const steps = useMemo(() => journeySteps(places), [places]);
  const [playing, setPlaying] = useState(() => !still && steps.length > 0 && !played());
  /** Two for each step: leaving and arriving. */
  const [half, setHalf] = useState(0);
  const running = playing && !still && steps.length > 0;
  const ms = stepMs(steps.length || 1);

  useEffect(() => {
    if (!running) return;
    rememberPlayed();
    const start = Date.now();
    const timer = setInterval(() => {
      const elapsed = Date.now() - start;
      if (elapsed >= steps.length * ms + WISHES_MS) return setPlaying(false);
      const step = Math.min(Math.floor(elapsed / ms), steps.length);
      setHalf(step * 2 + (elapsed / ms - step >= TRAVELLING ? 1 : 0));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [running, ms, steps.length]);

  const index = Math.min(half >> 1, steps.length);
  const arrived = Math.min((half + 1) >> 1, steps.length);
  const ending = index === steps.length;
  const shown = useMemo(
    () =>
      running
        ? [
            ...places.filter((p) => p.status === "home" || (ending && p.status === "wish")),
            ...steps.slice(0, arrived),
          ]
        : places,
    [running, places, steps, arrived, ending],
  );

  return {
    canPlay: !still && steps.length > 0,
    still: still && steps.length > 0,
    playing: running,
    /** The places on the map right now. */
    shown,
    /** The one it is going to; null once only the wishes are left. */
    current: running && !ending ? { place: steps[index], index } : null,
    previous: running && index > 0 && !ending ? { place: steps[index - 1], index: index - 1 } : null,
    lineMs: ms * TRAVELLING,
    hurried: running && ms < HURRIED_MS,
    play() {
      setHalf(0);
      setPlaying(true);
    },
    stop: () => setPlaying(false),
  };
}

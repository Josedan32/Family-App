/** What is left until `until`. From the clock and not from counting: the page may sleep. */
export function secondsLeft(until: number, now: number): number {
  return Math.max(0, Math.ceil((until - now) / 1000));
}

/** 90 → "1:30". */
export function clockText(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The time between sets. Neither `until` nor `left`: it is waiting to be started. */
export interface Rest {
  /** The time chosen, to start over with. */
  seconds: number;
  /** When it ends, while it runs. */
  until: number | null;
  /** What was left when it was paused. */
  left: number | null;
  /** The exercise it is for. */
  lineId: string | null;
}

export const DEFAULT_REST = 90;
export const REST_OPTIONS = [60, 90, 120, 180];
/** The most the API takes. */
export const MAX_REST = 3600;

export const run = (seconds: number, now: number, lineId: string | null): Rest => ({
  seconds, until: now + seconds * 1000, left: null, lineId,
});

export const stop = (rest: Rest): Rest => ({ ...rest, until: null, left: null });

export const pause = (rest: Rest, now: number): Rest =>
  rest.until === null ? rest : { ...rest, until: null, left: secondsLeft(rest.until, now) };

export const resume = (rest: Rest, now: number): Rest =>
  rest.left === null ? rest : { ...rest, until: now + rest.left * 1000, left: null };

export const addTime = (rest: Rest, seconds: number): Rest => ({
  ...rest,
  until: rest.until === null ? null : rest.until + seconds * 1000,
  left: rest.left === null ? null : rest.left + seconds,
});

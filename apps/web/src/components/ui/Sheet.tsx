"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { IconClose } from "@/components/ui/Icons";
import { liquidFrames, prefersReducedMotion } from "@/lib/liquid";

const EXIT_MS = 300;
const POUR_MS = 560;
/** From the bottom of a liquid sheet to the middle of its round button. */
const DROP_FROM_BOTTOM = 48;

/** The sheets on screen, the top one last: Escape is for that one alone. */
const openSheets: object[] = [];

const FOCUSABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex="0"]';

/** Keeps Tab going round inside the sheet: behind it, nothing can be used. */
function holdTab(event: KeyboardEvent, sheet: HTMLElement) {
  const stops = [...sheet.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    // checkVisibility is missing in jsdom and in Safari before 17.4.
    (el) => !el.matches(":disabled, [tabindex='-1']") && (el.checkVisibility?.() ?? true),
  );
  const edge = event.shiftKey ? stops[0] : stops.at(-1);
  const active = document.activeElement;
  if (active !== edge && active !== sheet && sheet.contains(active)) return;
  if (active === sheet && !event.shiftKey) return;
  event.preventDefault();
  (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
}

/** Full-screen on mobile, centred modal from md up (design-system.md §2). */
export function Sheet({
  open,
  onClose,
  title,
  children,
  animated = false,
  stacked = false,
  tall = false,
  side = false,
  pourFrom,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  /** Slides in and out. Its styles exist only in the personal hub. */
  animated?: boolean;
  /** Opens over another sheet: solid, because glass never lies on glass. */
  stacked?: boolean;
  /** As high as a phone's screen whatever it holds, for a list being filtered. */
  tall?: boolean;
  /** A panel from the right edge from md up; a bottom sheet on a phone. */
  side?: boolean;
  /**
   * Pours out of a round button at the bottom, which then closes it, as does a
   * touch outside. How far along the width that button is, from 0 to 1: where
   * the caller's own circle sits. Needs `animated`.
   */
  pourFrom?: number;
}) {
  const liquid = pourFrom !== undefined;
  const ref = useRef<HTMLDivElement>(null);
  // Callers pass an inline onClose, so it is a new function on every render.
  // Reading it through a ref keeps the effect below tied to `open` alone:
  // re-running it on each keystroke stole focus from the field being typed in,
  // and iOS dismissed the keyboard after every digit.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const sheet = {};
    const opener = document.activeElement;
    // The sheet or panel it is in, for when the opener is gone on closing.
    const around = opener?.parentElement?.closest<HTMLElement>('[tabindex="-1"]');
    function onKey(event: KeyboardEvent) {
      if (openSheets.at(-1) !== sheet) return;
      if (event.key === "Escape") onCloseRef.current();
      if (event.key === "Tab" && ref.current) holdTab(event, ref.current);
    }
    openSheets.push(sheet);
    document.addEventListener("keydown", onKey);
    ref.current?.focus();
    return () => {
      openSheets.splice(openSheets.indexOf(sheet), 1);
      document.removeEventListener("keydown", onKey);
      const back = opener?.isConnected ? opener : around;
      if (back instanceof HTMLElement) back.focus({ preventScroll: true });
    };
  }, [open]);

  // Stays on screen after `open` goes false for as long as the exit lasts. A
  // timer rather than `transitionend`, which never fires if the tab is hidden.
  const [lingering, setLingering] = useState(false);
  if (open && animated && !lingering) setLingering(true);
  useEffect(() => {
    if (open || !lingering) return;
    const timer = setTimeout(() => setLingering(false), prefersReducedMotion() ? 0 : EXIT_MS);
    return () => clearTimeout(timer);
  }, [open, lingering]);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (pourFrom === undefined || !dialog?.animate || prefersReducedMotion()) return;
    const { width, height } = dialog.getBoundingClientRect();
    const x = width * pourFrom;
    const y = height - DROP_FROM_BOTTOM;
    const frames = liquidFrames(x, y, Math.hypot(Math.max(x, width - x), y));
    const pour = dialog.animate(
      { clipPath: open ? frames : [...frames].reverse() },
      { duration: open ? POUR_MS : EXIT_MS, easing: "linear", fill: open ? "none" : "forwards" },
    );
    return () => pour.cancel();
  }, [open, pourFrom]);

  if (!open && !lingering) return null;

  return (
    <div
      aria-hidden={open ? undefined : true}
      data-closing={open ? undefined : ""}
      onClick={(event) => {
        if (liquid && event.target === event.currentTarget) onClose();
      }}
      className={`fixed inset-0 z-20 flex items-end justify-center bg-black/40 ${
        side ? "md:items-stretch md:justify-end" : "md:items-center"
      } ${animated ? "hub-backdrop" : ""} ${open ? "" : "pointer-events-none"}`}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-side={side || undefined}
        data-liquid={liquid || undefined}
        className={`flex w-full outline-none flex-col overflow-hidden rounded-t-2xl ${
          side
            ? "max-h-[calc(100dvh-2.5rem-env(safe-area-inset-top,0px))] md:max-h-none md:w-[28rem] md:rounded-none md:rounded-l-2xl"
            : "max-h-[100dvh] md:max-h-[90dvh] md:max-w-lg md:rounded-2xl"
        } ${
          animated && !liquid ? "hub-sheet" : ""
        } ${animated && !stacked ? "hub-glass" : "bg-bg"} ${
          tall ? "h-[calc(100dvh-1rem-env(safe-area-inset-top,0px))] md:h-[90dvh]" : ""
        }`}
      >
        <div className="flex items-center justify-between px-4 pb-2 pt-4">
          <h2 className="text-[1.75rem] font-bold tracking-tight">{title}</h2>
          {liquid ? null : (
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="-mr-3 flex h-11 w-11 flex-none items-center justify-center text-text-muted"
            >
              <IconClose />
            </button>
          )}
        </div>
        <div className="scroll-area min-h-0 flex-1 px-4 pb-4">{children}</div>
        {liquid ? (
          <div className="pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]">
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              style={{ marginLeft: `calc(${pourFrom * 100}% - 1.75rem)` }}
              className="hub-orb hub-press flex h-14 w-14 items-center justify-center rounded-full bg-brand text-[1.375rem] text-brand-contrast"
            >
              <IconClose />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

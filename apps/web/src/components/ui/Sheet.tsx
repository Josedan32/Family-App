"use client";

import { useEffect, useRef, useState } from "react";

import { IconClose } from "@/components/ui/Icons";

const EXIT_MS = 300;

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Full-screen on mobile, centred modal from md up (design-system.md §2). */
export function Sheet({
  open,
  onClose,
  title,
  children,
  animated = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  /** Slides in and out. Its styles exist only in the personal hub. */
  animated?: boolean;
}) {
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
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onCloseRef.current();
    }
    document.addEventListener("keydown", onKey);
    ref.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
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

  if (!open && !lingering) return null;

  return (
    <div
      aria-hidden={open ? undefined : true}
      data-closing={open ? undefined : ""}
      className={`fixed inset-0 z-20 flex items-end justify-center bg-black/40 md:items-center ${
        animated ? "hub-backdrop" : ""
      } ${open ? "" : "pointer-events-none"}`}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`flex max-h-[100dvh] w-full flex-col overflow-hidden rounded-t-2xl md:max-h-[90dvh] md:max-w-lg md:rounded-2xl ${
          animated ? "hub-sheet hub-glass" : "bg-bg"
        }`}
      >
        <div className="flex items-center justify-between px-5 pb-2 pt-4">
          <h2 className="text-[2rem] font-bold tracking-tight">{title}</h2>
          <button onClick={onClose} aria-label="Cerrar" className="text-text-muted">
            <IconClose />
          </button>
        </div>
        <div className="scroll-area min-h-0 flex-1 px-5 pb-4">{children}</div>
      </div>
    </div>
  );
}

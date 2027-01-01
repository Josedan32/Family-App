"use client";

import { useId } from "react";

/** A titled card that loads and fails on its own. */
export function Panel({
  id,
  tour,
  title,
  note,
  action,
  loading = false,
  error = false,
  onRetry,
  minHeight,
  focusable = false,
  className = "",
  children,
}: {
  /** To link to it from another page. */
  id?: string;
  /** Its `data-tour`, for the guided tour to point at. */
  tour?: string;
  title: string;
  /** What matters about it, next to the title. */
  note?: string;
  action?: React.ReactNode;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  /** Its height once loaded, so nothing jumps when the data arrives. */
  minHeight?: string;
  /** Takes the focus when a sheet closes and what opened it is gone. */
  focusable?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  const titleId = useId();
  return (
    <section
      id={id}
      data-tour={tour}
      aria-labelledby={titleId}
      aria-busy={loading || undefined}
      tabIndex={focusable ? -1 : undefined}
      style={{ minHeight }}
      className={`hub-card flex min-w-0 scroll-mt-[calc(5.25rem+env(safe-area-inset-top,0px))] flex-col gap-4 p-4 xl:gap-2 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-auto flex-wrap items-baseline gap-x-2">
          <h2 id={titleId} className="text-base font-semibold">
            {title}
          </h2>
          {note ? <p className="text-xs text-text-muted">{note}</p> : null}
        </div>
        {loading || error ? null : action}
      </div>
      {error ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-4 text-center">
          <p className="text-sm text-text-muted">No pudimos cargar esta sección.</p>
          <button
            type="button"
            onClick={onRetry}
            className="hub-press min-h-[44px] rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand"
          >
            Reintentar
          </button>
        </div>
      ) : loading ? (
        <div aria-hidden="true" className="flex-1 animate-pulse rounded-xl bg-surface-sunken" />
      ) : (
        children
      )}
    </section>
  );
}

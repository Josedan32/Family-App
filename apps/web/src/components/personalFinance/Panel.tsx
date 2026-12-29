"use client";

import { useId } from "react";

/** A titled card that loads and fails on its own. */
export function Panel({
  title,
  action,
  loading = false,
  error = false,
  onRetry,
  minHeight,
  className = "",
  children,
}: {
  title: string;
  action?: React.ReactNode;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  /** Its height once loaded, so nothing jumps when the data arrives. */
  minHeight?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      aria-busy={loading || undefined}
      style={{ minHeight }}
      className={`hub-card flex min-w-0 flex-col gap-3 p-4 xl:gap-2 xl:py-3 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={titleId} className="text-[0.9375rem] font-semibold">
          {title}
        </h2>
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

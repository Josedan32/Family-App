"use client";

import { useState, type Ref } from "react";

/** How many a narrow screen shows before asking for the rest. */
const FEW = 5;

/**
 * What was put in or taken out of something, newest first. On a computer it
 * scrolls inside its card. On a phone it starts short, and deleting waits
 * behind "Editar": both are one tap away.
 */
export function HistoryCard({
  title, regionLabel = title, count, editable, listRef, className = "", children,
}: {
  title: string;
  regionLabel?: string;
  count: number;
  /** Its rows can be deleted. Each delete button wears `history-remove`. */
  editable: boolean;
  /** Takes the focus when a row that had it is gone. */
  listRef: Ref<HTMLElement>;
  className?: string;
  children: React.ReactNode;
}) {
  const [all, setAll] = useState(false);
  const [editing, setEditing] = useState(false);
  return (
    <section
      ref={listRef}
      aria-label={regionLabel}
      tabIndex={-1}
      className={`hub-card flex min-w-0 flex-col p-4 outline-none ${className}`}
    >
      <div className="flex min-h-11 items-center justify-between gap-2 md:min-h-8">
        <h2 className="text-base font-semibold">
          {title}
          {count ? <span className="tabular ml-2 text-xs font-normal text-text-muted">{count}</span> : null}
        </h2>
        {editable && count ? (
          <button
            type="button"
            aria-pressed={editing}
            onClick={() => setEditing(!editing)}
            className="hub-press -mr-2 min-h-11 px-2 text-sm font-semibold text-brand md:hidden"
          >
            {editing ? "Listo" : "Editar"}
          </button>
        ) : null}
      </div>
      <div
        className={`lg:-mr-2 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-2 ${
          all ? "" : "max-lg:[&_li:nth-child(n+6)]:hidden"
        } ${editing ? "" : "max-md:[&_.history-remove]:hidden"}`}
      >
        {children}
      </div>
      {count > FEW && !all ? (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="hub-press mt-2 min-h-11 text-sm font-semibold text-brand lg:hidden"
        >
          Ver los {count}
        </button>
      ) : null}
    </section>
  );
}

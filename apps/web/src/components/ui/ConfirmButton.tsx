"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "./Button";

/**
 * A button that asks before it acts, in place. The focus moves to "No", so a
 * second tap or Enter by accident changes nothing.
 */
export function ConfirmButton({
  label,
  pendingLabel,
  question,
  confirmLabel,
  onConfirm,
  pending = false,
  danger = true,
  primary = false,
  className = "",
}: {
  label: string;
  /** Replaces `label` while the change is being saved. */
  pendingLabel?: string;
  question: string;
  confirmLabel: string;
  onConfirm: () => void;
  pending?: boolean;
  /** Off for something that deletes nothing. */
  danger?: boolean;
  /** For the main action of the page. */
  primary?: boolean;
  className?: string;
}) {
  const [asking, setAsking] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const answered = useRef(false);

  useEffect(() => {
    // Nothing to move on the first render, only when one view replaces the other.
    if (asking || answered.current) root.current?.querySelector("button")?.focus();
    answered.current = false;
  }, [asking]);

  function answer(yes: boolean) {
    answered.current = true;
    setAsking(false);
    if (yes) onConfirm();
  }

  if (!asking) {
    return (
      <div ref={root} className={`flex flex-col ${className}`}>
        <Button
          type="button"
          variant={primary ? "primary" : "secondary"}
          className={danger ? "!text-danger" : ""}
          disabled={pending}
          onClick={() => setAsking(true)}
        >
          {pending && pendingLabel ? pendingLabel : label}
        </Button>
      </div>
    );
  }

  return (
    <div
      ref={root}
      role="group"
      aria-label={question}
      className="flex basis-full flex-wrap items-center justify-end gap-2"
    >
      <span className="min-w-32 flex-1 text-sm text-text-muted">{question}</span>
      <Button type="button" variant="secondary" onClick={() => answer(false)}>
        No
      </Button>
      <Button type="button" variant={danger ? "danger" : "primary"} onClick={() => answer(true)}>
        {confirmLabel}
      </Button>
    </div>
  );
}

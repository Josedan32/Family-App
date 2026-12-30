"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

/** Marks, in the history entry itself, a panel opened from this page. */
const OPENED_HERE = "fhPanel";

/** Every panel that lives in the address. Only one at a time. */
const PANELS = ["ver", "registrar", "avisos"];

/** This page's address with some parameters changed; `null` takes one away. */
export function addressWith(changes: Record<string, string | null>): string {
  const params = new URLSearchParams(window.location.search);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) params.delete(name);
    else params.set(name, value);
  }
  const search = params.toString();
  return search ? `?${search}` : window.location.pathname;
}

/**
 * A panel that lives in the address: Back closes it and reloading keeps it.
 * Through the browser's own history, because a router navigation would wait
 * for the server.
 */
export function useUrlPanel(name: string, value: string) {
  const open = useSearchParams().get(name) === value;
  // Going back takes a moment. A second tap meanwhile would leave the page.
  const leaving = useRef(false);
  useEffect(() => {
    leaving.current = false;
  }, [open]);

  return {
    open,
    show() {
      if (open) return;
      const params = new URLSearchParams(window.location.search);
      const instead = PANELS.find((panel) => params.has(panel));
      if (instead === undefined) {
        window.history.pushState({ [OPENED_HERE]: name }, "", addressWith({ [name]: value }));
        return;
      }
      // It takes the other's place, so Back still closes in one step.
      const here = window.history.state?.[OPENED_HERE] === instead;
      window.history.replaceState(
        here ? { [OPENED_HERE]: name } : null, "", addressWith({ [instead]: null, [name]: value }),
      );
    },
    hide() {
      if (!open || leaving.current) return;
      leaving.current = true;
      if (window.history.state?.[OPENED_HERE] === name) window.history.back();
      // Opened by its address: what is behind it is another page.
      else window.history.replaceState(null, "", addressWith({ [name]: null }));
    },
  };
}

/** Recording a movement: opened from the bottom bar, shown by the dashboard. */
export const ENTRY_HREF = "/personal/finanzas?registrar=1";

export function useEntryPanel() {
  return useUrlPanel("registrar", "1");
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/** Sent when a link is held: whatever offered it has no click to close itself on. */
export const LEAVE_HELD = "leave-held";

/** What the page on screen does when the browser goes back, if it has unsaved changes. */
let holdBack: ((event: PopStateEvent) => void) | null = null;

// Listeners of the window run in the order they were added, and the router
// changes the page in its own. `instrumentation-client.ts` loads this first.
if (typeof window !== "undefined") {
  window.addEventListener("popstate", (event) => holdBack?.(event));
}

/** The link a plain click would follow within the app, if it leads to another page. */
function pageBehind(event: MouseEvent): string | null {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return null;
  }
  const link = event.target instanceof Element ? event.target.closest("a") : null;
  if (!link?.href || (link.target && link.target !== "_self") || link.hasAttribute("download")) {
    return null;
  }
  const { origin, pathname, search, hash } = new URL(link.href);
  // Another site unloads this one, and the browser asks by itself.
  if (origin !== window.location.origin || pathname === window.location.pathname) return null;
  return pathname + search + hash;
}

/**
 * Holds whoever leaves the page while `unsaved`: by a link, by going back or
 * by closing the tab. The browser asks about the last one; for the others
 * `asking` turns true and the page asks. The App Router offers no way to do it.
 */
export function useLeaveGuard(unsaved: boolean) {
  const router = useRouter();
  const [exit, setExit] = useState<{ take: () => void } | null>(null);
  const leaving = useRef(false);
  const page = useRef<{ path: string; href: string; state: unknown } | null>(null);

  // The entry of this page as it is now: a panel in the address changes it.
  useEffect(() => {
    const { pathname, href } = window.location;
    page.current ??= { path: pathname, href, state: null };
    if (pathname === page.current.path) {
      page.current = { path: pathname, href, state: window.history.state };
    }
  });

  useEffect(() => {
    if (!unsaved) return;

    function onClick(event: MouseEvent) {
      const href = leaving.current ? null : pageBehind(event);
      if (href === null) return;
      event.preventDefault();
      event.stopPropagation();
      window.dispatchEvent(new Event(LEAVE_HELD));
      setExit({ take: () => router.push(href) });
    }

    function onPopState(event: PopStateEvent) {
      const here = page.current;
      if (leaving.current || !here || window.location.pathname === here.path) return;
      // Before the router hears of it, the page takes its place again.
      event.stopImmediatePropagation();
      window.history.pushState(here.state, "", here.href);
      setExit({ take: () => window.history.back() });
    }

    function onUnload(event: BeforeUnloadEvent) {
      if (!leaving.current) event.preventDefault();
    }

    window.addEventListener("click", onClick, true);
    holdBack = onPopState;
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("click", onClick, true);
      holdBack = null;
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [unsaved, router]);

  return {
    asking: exit !== null,
    stay: () => setExit(null),
    leave() {
      leaving.current = true;
      setExit(null);
      exit?.take();
    },
  };
}

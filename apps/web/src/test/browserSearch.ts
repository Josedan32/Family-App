import { useSyncExternalStore } from "react";

/**
 * `useSearchParams` as Next keeps it: in step with the address, whether it was
 * changed through `window.history` or with the browser's own Back.
 */
export function useBrowserSearch(): URLSearchParams {
  const search = useSyncExternalStore(subscribe, () => window.location.search);
  return new URLSearchParams(search);
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener("popstate", notify);
    for (const method of ["pushState", "replaceState"] as const) {
      const original = History.prototype[method];
      window.history[method] = function (...args: Parameters<History["pushState"]>) {
        original.apply(this, args);
        notify();
      };
    }
  }
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

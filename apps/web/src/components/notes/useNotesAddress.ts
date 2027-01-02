import { useSearchParams } from "next/navigation";

import { addressWith } from "@/lib/urlPanel";

/** In each history entry of this page: what was open before it. */
const CAME_FROM = "fhNotes";

const now = () => new URLSearchParams(window.location.search).get("nota");

/** The open page lives in the address: Back returns to the one before, and reloading keeps it. */
export function useNotesAddress() {
  const params = useSearchParams();
  return {
    note: params.get("nota"),

    open(id: string | null) {
      if (now() === id) return;
      window.history.pushState({ [CAME_FROM]: { note: now() } }, "", addressWith({ nota: id }));
    },

    /** Up to the page it is in, or to the tree: by going back when it came from there. */
    up(id: string | null) {
      const from = window.history.state?.[CAME_FROM] as { note: string | null } | undefined;
      if (from && from.note === id) window.history.back();
      else this.open(id);
    },

    /** The open page is gone, and so is its address. */
    replace(id: string | null) {
      // Only with the mark of this page: given its own state back, the router
      // takes the change for one of its own and draws nothing.
      const mark = { [CAME_FROM]: window.history.state?.[CAME_FROM] };
      window.history.replaceState(mark, "", addressWith({ nota: id }));
    },
  };
}

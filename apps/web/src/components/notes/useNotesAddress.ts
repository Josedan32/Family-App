import { useSearchParams } from "next/navigation";

import { addressWith } from "@/lib/urlPanel";

/** In each history entry: how many were opened from this page, and at which one the area. */
const OPENED_HERE = "fhNotes";
interface Opened {
  depth: number;
  area: number;
}

const opened = (): Opened => window.history.state?.[OPENED_HERE] ?? { depth: 0, area: 0 };
const now = (name: string) => new URLSearchParams(window.location.search).get(name);

function push(changes: Record<string, string | null>, isArea = false) {
  const { depth, area } = opened();
  const next = { depth: depth + 1, area: isArea ? depth + 1 : area };
  window.history.pushState({ [OPENED_HERE]: next }, "", addressWith(changes));
}
/** Only with the mark of this page: given its own state back, the router takes the change for one of its own and draws nothing. */
const replace = (changes: Record<string, string | null>) =>
  window.history.replaceState({ [OPENED_HERE]: opened() }, "", addressWith(changes));

/** The open area and the open note live in the address: Back closes each, and reloading keeps them. */
export function useNotesAddress() {
  const params = useSearchParams();
  return {
    area: params.get("area"),
    note: params.get("nota"),

    openArea(id: string) {
      if (now("area") === id) return;
      if (now("area")) replace({ area: id, nota: null });
      else push({ area: id, nota: null }, true);
    },
    openNote(id: string) {
      if (now("nota") === id) return;
      // With one already open it takes its place, so Back leaves in one step.
      if (now("nota")) replace({ nota: id });
      else push({ nota: id });
    },
    closeNote() {
      if (!now("nota")) return;
      if (opened().depth > opened().area) window.history.back();
      else replace({ nota: null });
    },
    closeArea() {
      const { depth, area } = opened();
      if (area > 0) window.history.go(area - depth - 1);
      else replace({ area: null, nota: null });
    },
  };
}

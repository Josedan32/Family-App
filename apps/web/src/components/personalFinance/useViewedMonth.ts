"use client";

import { useSearchParams } from "next/navigation";

import { isMonth } from "@/lib/months";
import { addressWith } from "@/lib/urlPanel";

/** The month in the address, and how to look at another one. */
export function useViewedMonth(thisMonth: string) {
  const asked = useSearchParams().get("mes");
  return [
    isMonth(asked) ? asked : thisMonth,
    // The browser's own history: a router navigation would wait for the server.
    (mes: string) => window.history.replaceState(null, "", addressWith({ mes })),
  ] as const;
}

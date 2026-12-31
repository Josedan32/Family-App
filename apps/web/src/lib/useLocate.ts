"use client";

import { usePathname, useSearchParams } from "next/navigation";

import { locate, type Location } from "./navigation";

/** Where the current URL falls in the menus. */
export function useLocate(): Location {
  return locate(usePathname(), useSearchParams().get("tab"));
}

/** Changes with every navigation: what a menu left open has to forget. */
export function useAddress(): string {
  return `${usePathname()}?${useSearchParams()}`;
}

"use client";

import { usePathname, useSearchParams } from "next/navigation";

import { locate, type Location } from "./navigation";

/** Where the current URL falls in the menus. */
export function useLocate(): Location {
  return locate(usePathname(), useSearchParams().get("tab"));
}

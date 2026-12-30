"use client";

import { useSyncExternalStore } from "react";

import { Segmented } from "@/components/ui/Segmented";
import { currentTheme, setTheme, subscribeTheme, type Theme } from "@/lib/theme";

const OPTIONS: { value: Theme; label: string }[] = [
  { value: "light", label: "Claro" },
  { value: "dark", label: "Oscuro" },
];

export function ThemeSettings() {
  // The server cannot know it, so nothing is marked until the browser says.
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, () => null);

  return <Segmented label="Apariencia" options={OPTIONS} value={theme} onChange={setTheme} />;
}

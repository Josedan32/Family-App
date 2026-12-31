"use client";

import { useSyncExternalStore } from "react";

import { Segmented } from "@/components/ui/Segmented";
import { currentTheme, subscribeTheme, switchTheme, type Theme } from "@/lib/theme";

const OPTIONS: { value: Theme; label: string }[] = [
  { value: "light", label: "Claro" },
  { value: "dark", label: "Oscuro" },
];

export function ThemeSettings() {
  // The server cannot know it, so nothing is marked until the browser says.
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, () => null);

  function choose(chosen: Theme, pressed: HTMLElement) {
    const box = pressed.getBoundingClientRect();
    switchTheme(chosen, { x: box.left + box.width / 2, y: box.top + box.height / 2 });
  }

  return <Segmented compact label="Apariencia" options={OPTIONS} value={theme} onChange={choose} />;
}

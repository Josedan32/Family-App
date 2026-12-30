"use client";

import { useSyncExternalStore } from "react";

import { currentTheme, setTheme, subscribeTheme, type Theme } from "@/lib/theme";

const OPTIONS: { value: Theme; label: string }[] = [
  { value: "light", label: "Claro" },
  { value: "dark", label: "Oscuro" },
];

export function ThemeSettings() {
  // The server cannot know it, so nothing is marked until the browser says.
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, () => null);

  return (
    <div role="radiogroup" aria-label="Apariencia" className="flex flex-col gap-2">
      {OPTIONS.map((option) => {
        const selected = theme === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => setTheme(option.value)}
            className={`flex flex-col gap-0.5 rounded-xl border p-3.5 text-left ${
              selected ? "border-brand bg-brand-tint" : "border-border bg-surface"
            }`}
          >
            <span className={`font-semibold ${selected ? "text-brand" : ""}`}>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

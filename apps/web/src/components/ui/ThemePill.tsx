"use client";

import { useSyncExternalStore } from "react";

import { currentTheme, subscribeTheme, switchTheme } from "@/lib/theme";

/** Light or dark in one press; the new theme spreads from the pill. */
export function ThemePill({ className = "" }: { className?: string }) {
  // The server cannot know the theme, so it draws the light position.
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, () => null);
  const dark = theme === "dark";

  function toggle(event: React.MouseEvent<HTMLButtonElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    switchTheme(currentTheme() === "dark" ? "light" : "dark", {
      x: box.left + box.width / 2,
      y: box.top + box.height / 2,
    });
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Modo oscuro"
      onClick={toggle}
      className={`theme-pill ${className}`}
    >
      <span className="theme-pill-track">
        <span aria-hidden="true" className="theme-pill-thumb" />
        <Glyph>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </Glyph>
        <Glyph>
          <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
        </Glyph>
      </span>
    </button>
  );
}

function Glyph({ children }: { children: React.ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

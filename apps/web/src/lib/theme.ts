import { prefersReducedMotion, stainFrames } from "./liquid";

export const THEME_STORAGE_KEY = "fh-theme";

export type Theme = "light" | "dark";

const CHANGE_EVENT = "fh-theme-change";
const SYSTEM_DARK = "(prefers-color-scheme: dark)";

/** What is on screen: the member's choice, or the system's without one. */
export function currentTheme(): Theme {
  const chosen = document.documentElement.dataset.theme;
  if (chosen === "light" || chosen === "dark") return chosen;
  return window.matchMedia?.(SYSTEM_DARK).matches ? "dark" : "light";
}

export function subscribeTheme(onChange: () => void): () => void {
  const system = window.matchMedia?.(SYSTEM_DARK);
  window.addEventListener(CHANGE_EVENT, onChange);
  system?.addEventListener("change", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    system?.removeEventListener("change", onChange);
  };
}

export function setTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Private browsing can throw on write: it still applies to this page
    // load, it just won't be remembered next visit.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Quick to the edges, still long enough to be seen. A touch finishes it. */
const SWITCH_MS = 900;

/**
 * The same change, spreading over the page from the point that was pressed.
 * Without view transitions, or for a member who asked for less motion, it is
 * instant.
 */
export function switchTheme(theme: Theme, { x, y }: { x: number; y: number }): void {
  const root = document.documentElement;
  if (theme === currentTheme() || !document.startViewTransition || prefersReducedMotion()) {
    setTheme(theme);
    return;
  }
  // Turns off the default cross-fade for this transition only (globals.css).
  root.dataset.themeSwitching = "";
  const transition = document.startViewTransition(() => setTheme(theme));
  // The page cannot be used while it spreads, so nobody has to sit through it.
  const skip = () => transition.skipTransition();
  window.addEventListener("pointerdown", skip, { once: true });
  const done = () => {
    window.removeEventListener("pointerdown", skip);
    delete root.dataset.themeSwitching;
  };
  void transition.finished.then(done, done);
  void transition.ready.then(
    () => {
      root.animate(
        { clipPath: stainFrames(x, y, window.innerWidth, window.innerHeight) },
        { duration: SWITCH_MS, easing: "linear", pseudoElement: "::view-transition-new(root)" },
      );
    },
    // Skipped, for instance in a hidden tab: the theme has changed all the same.
    () => {},
  );
}

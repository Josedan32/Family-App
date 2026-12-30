export const THEME_STORAGE_KEY = "fh-theme";

export type Theme = "light" | "dark";

const CHANGE_EVENT = "fh-theme-change";
const SYSTEM_DARK = "(prefers-color-scheme: dark)";

/** What is on screen: the member's choice, or the system's without one. */
export function currentTheme(): Theme {
  const chosen = document.documentElement.dataset.theme;
  if (chosen === "light" || chosen === "dark") return chosen;
  return window.matchMedia(SYSTEM_DARK).matches ? "dark" : "light";
}

export function subscribeTheme(onChange: () => void): () => void {
  const system = window.matchMedia(SYSTEM_DARK);
  window.addEventListener(CHANGE_EVENT, onChange);
  system.addEventListener("change", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    system.removeEventListener("change", onChange);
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

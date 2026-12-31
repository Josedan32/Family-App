import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ThemePill } from "@/components/ui/ThemePill";
import { THEME_STORAGE_KEY } from "@/lib/theme";

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  delete document.documentElement.dataset.theme;
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("ThemePill", () => {
  it("shows the theme on screen", () => {
    document.documentElement.dataset.theme = "dark";
    render(<ThemePill />);
    expect(screen.getByRole("switch", { name: "Modo oscuro" })).toBeChecked();
  });

  it("switches both ways and remembers the choice", () => {
    render(<ThemePill />);
    const pill = screen.getByRole("switch", { name: "Modo oscuro" });
    expect(pill).not.toBeChecked();

    fireEvent.click(pill);
    expect(pill).toBeChecked();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    fireEvent.click(pill);
    expect(pill).not.toBeChecked();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });
});

import { act, fireEvent, render, screen } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ThemeSettings } from "../(app)/ajustes/visualizacion/ThemeSettings";

const KEY = "fh-theme";
let systemDark: boolean;
let systemChanged: (() => void) | undefined;

beforeEach(() => {
  systemDark = false;
  systemChanged = undefined;
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query.includes("dark") && systemDark;
    },
    addEventListener: (_: string, listener: () => void) => {
      systemChanged = listener;
    },
    removeEventListener: () => undefined,
  }));
});
afterEach(() => {
  delete document.documentElement.dataset.theme;
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const chosen = () => screen.getByRole("radio", { checked: true }).textContent;

describe("ThemeSettings", () => {
  it("offers light and dark, and nothing automatic", () => {
    render(<ThemeSettings />);
    const group = screen.getByRole("radiogroup", { name: "Apariencia" });
    expect(group).toBeInTheDocument();
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Claro", "Oscuro"]);
  });

  it("marks what is on screen even when it comes from the system", () => {
    systemDark = true;
    render(<ThemeSettings />);
    expect(chosen()).toBe("Oscuro");
    expect(window.localStorage.getItem(KEY)).toBeNull();

    systemDark = false;
    act(() => systemChanged?.());
    expect(chosen()).toBe("Claro");
  });

  it("keeps an earlier choice over the system", () => {
    systemDark = true;
    document.documentElement.dataset.theme = "light";
    render(<ThemeSettings />);
    expect(chosen()).toBe("Claro");
  });

  it("applies at once and is remembered under the same key", () => {
    render(<ThemeSettings />);
    fireEvent.click(screen.getByRole("radio", { name: "Oscuro" }));

    expect(chosen()).toBe("Oscuro");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem(KEY)).toBe("dark");
  });

  it("still applies when the browser refuses to store it", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    render(<ThemeSettings />);
    fireEvent.click(screen.getByRole("radio", { name: "Oscuro" }));
    expect(chosen()).toBe("Oscuro");
  });

  it("does not guess on the server", () => {
    expect(renderToString(<ThemeSettings />)).not.toContain('aria-checked="true"');
  });

  it("replaces the floating button", () => {
    const src = join(process.cwd(), "src");
    expect(existsSync(join(src, "components/ui/ThemeToggle.tsx"))).toBe(false);
    expect(readFileSync(join(src, "app/layout.tsx"), "utf8")).not.toContain("ThemeToggle");
  });
});

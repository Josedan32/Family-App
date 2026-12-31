import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { switchTheme } from "../theme";

const root = document.documentElement;
let reduce = false;

beforeEach(() => {
  reduce = false;
  delete root.dataset.theme;
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduced-motion") && reduce,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "startViewTransition");
  Reflect.deleteProperty(root, "animate");
});

function withTransitions(finished: Promise<void> = Promise.resolve()) {
  const animate = vi.fn();
  const skipTransition = vi.fn();
  const start = vi.fn((update: () => void) => {
    update();
    return { ready: Promise.resolve(), finished, skipTransition };
  });
  Object.assign(document, { startViewTransition: start });
  Object.assign(root, { animate });
  return { animate, start, skipTransition };
}

describe("switchTheme", () => {
  it("spreads the new theme from the point that was pressed", async () => {
    const { animate } = withTransitions();
    switchTheme("dark", { x: 40, y: 60 });
    await vi.waitFor(() => expect(animate).toHaveBeenCalled());
    expect(root.dataset.theme).toBe("dark");
    const [keyframes, options] = animate.mock.calls[0];
    expect(keyframes.clipPath[0]).toContain("40.0px 60.0px");
    expect(options.pseudoElement).toBe("::view-transition-new(root)");
    await vi.waitFor(() => expect(root.dataset.themeSwitching).toBeUndefined());
  });

  it("is finished at once by a touch", () => {
    const { skipTransition } = withTransitions(new Promise(() => {}));
    switchTheme("dark", { x: 0, y: 0 });
    window.dispatchEvent(new Event("pointerdown"));
    expect(skipTransition).toHaveBeenCalled();
  });

  it("just changes for a member who asked for less motion", () => {
    reduce = true;
    const { start } = withTransitions();
    switchTheme("dark", { x: 0, y: 0 });
    expect(root.dataset.theme).toBe("dark");
    expect(start).not.toHaveBeenCalled();
  });

  it("just changes where the browser cannot animate it", () => {
    switchTheme("light", { x: 0, y: 0 });
    expect(root.dataset.theme).toBe("light");
  });

  it("does nothing when that theme is already on screen", () => {
    root.dataset.theme = "dark";
    const { start } = withTransitions();
    switchTheme("dark", { x: 0, y: 0 });
    expect(start).not.toHaveBeenCalled();
  });
});

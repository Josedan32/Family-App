import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  dismissTour,
  leaveTour,
  moveOf,
  travelFrom,
  arrive,
  nextModule,
  previousModule,
  readTour,
  resetTourMemory,
  resumeTour,
  startTour,
  useTour,
} from "../tour/progress";

beforeEach(() => {
  localStorage.clear();
  resetTourMemory();
});

describe("the tour's progress", () => {
  it("walks the modules in order and forgets itself at the end", () => {
    startTour("ana", ["finances", "gym"]);
    expect(readTour()).toMatchObject({ modules: ["finances", "gym"], at: 0, running: true });
    nextModule();
    expect(readTour()).toMatchObject({ at: 1, running: true, backwards: false });
    nextModule();
    expect(readTour()).toBeNull();
    expect(localStorage).toHaveLength(0);
  });

  it("goes back to the module before, by its end", () => {
    startTour("ana", ["finances", "gym"]);
    nextModule();
    previousModule();
    expect(readTour()).toMatchObject({ at: 0, backwards: true });
    previousModule();
    expect(readTour()).toMatchObject({ at: 0 });
  });

  it("does not start without modules", () => {
    startTour("ana", []);
    expect(readTour()).toBeNull();
  });

  it("is picked up where it was left, also after a reload", () => {
    startTour("ana", ["finances", "gym", "travel"]);
    nextModule();
    leaveTour();
    resetTourMemory();
    expect(readTour()).toMatchObject({ at: 1, running: false });
    resumeTour();
    expect(readTour()).toMatchObject({ at: 1, running: true });
  });

  it("does not run by itself after a reload", () => {
    startTour("ana", ["finances"]);
    resetTourMemory();
    expect(readTour()).toMatchObject({ running: false });
  });

  it("remembers that nobody wants to be asked again", () => {
    startTour("ana", ["finances"]);
    leaveTour();
    dismissTour();
    resetTourMemory();
    expect(readTour()).toMatchObject({ dismissed: true });
  });

  it("belongs to one person on a shared device", () => {
    startTour("ana", ["finances"]);
    leaveTour();
    expect(renderHook(() => useTour("ana")).result.current).not.toBeNull();
    expect(renderHook(() => useTour("luis")).result.current).toBeNull();
  });

  it.each(["{", "null", '{"modules":["nope"],"at":0}', '{"user":"ana","modules":["gym"],"at":7}'])(
    "ignores what it cannot read: %s",
    (stored) => {
      localStorage.setItem("fh-tour", stored);
      expect(readTour()).toBeNull();
    },
  );

  it("works where the browser refuses to store", () => {
    const refused = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    const { result } = renderHook(() => useTour("ana"));
    act(() => startTour("ana", ["gym"]));
    expect(result.current).toMatchObject({ running: true });
    refused.mockRestore();
  });
});

describe("where the tour takes the member", () => {
  const GYM = "/personal/gym";
  const move = (tab: "gym" | "home" | null, path: string) => moveOf(readTour()!, tab, path);

  it("goes to the module, and waits while the page changes", () => {
    startTour("ana", ["gym"]);
    expect(move("home", "/")).toBe("go");
    travelFrom("/");
    expect(move("home", "/")).toBe("wait");
    expect(move("gym", GYM)).toBe("show");
  });

  it("stops when they leave the module by themselves", () => {
    startTour("ana", ["gym"]);
    arrive();
    expect(move("gym", GYM)).toBe("show");
    expect(move("home", "/")).toBe("leave");
  });

  it("skips a module that sends them somewhere else, instead of insisting", () => {
    startTour("ana", ["gym"]);
    travelFrom("/ajustes/visualizacion");
    expect(move("home", "/")).toBe("skip");
  });

  it("starts afresh with each module", () => {
    startTour("ana", ["travel", "gym"]);
    arrive();
    nextModule();
    expect(move("home", "/")).toBe("go");
  });
});

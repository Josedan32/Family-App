import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import TourStage from "@/components/tour/TourStage";
import type { ModuleId } from "@/lib/modules";
import { nextModule, readTour, resetTourMemory, startTour } from "@/lib/tour/progress";

const hidden = new Set<string>();

beforeEach(() => {
  localStorage.clear();
  resetTourMemory();
  hidden.clear();
  // jsdom has no layout: what is on screen is said here.
  Element.prototype.checkVisibility = function (this: Element) {
    return !hidden.has(this.getAttribute("data-tour") ?? "");
  };
});
afterEach(cleanup);

function show(modules: ModuleId[], anchors: string[], extra?: React.ReactNode) {
  startTour("ana", modules);
  return render(
    <main>
      <h1>Gym</h1>
      {anchors.map((anchor) => (
        <p key={anchor} data-tour={anchor}>{anchor}</p>
      ))}
      {extra}
      <TourStage tour={readTour()!} />
    </main>,
  );
}

const step = (name: string) => screen.findByRole("dialog", { name });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("the tour on a page", () => {
  it("walks the steps of the module and hands over to the next one", async () => {
    show(["gym", "travel"], ["gym.create", "gym.sections"]);
    expect(await step("Crea tu rutina")).toHaveTextContent("Gym · 1 de 2");
    press("Siguiente");
    await step("Progreso, historial y más");
    press("Siguiente módulo");
    expect(readTour()).toMatchObject({ at: 1, running: true });
  });

  it("skips what is not on screen", async () => {
    hidden.add("gym.create");
    show(["gym"], ["gym.create", "gym.sections"]);
    await step("Progreso, historial y más");
    expect(screen.queryByText("Crea tu rutina")).not.toBeInTheDocument();
    press("Terminar");
    expect(readTour()).toBeNull();
  });

  it("still says what the module is for when none of its steps are there", async () => {
    show(["gym"], []);
    expect(await step("Gym")).toHaveTextContent("Tus rutinas, cada entrenamiento y tu progreso.");
  });

  it("goes back to the module before from the first step", async () => {
    show(["travel", "gym"], ["gym.create", "gym.sections"]);
    cleanup();
    act(() => nextModule());
    render(
      <main>
        <h1>Gym</h1>
        <p data-tour="gym.create" />
        <p data-tour="gym.sections" />
        <TourStage tour={readTour()!} />
      </main>,
    );
    await step("Crea tu rutina");
    press("Atrás");
    expect(readTour()).toMatchObject({ at: 0, backwards: true });
  });

  it("offers no way back from the very first step", async () => {
    show(["gym"], ["gym.create"]);
    await step("Crea tu rutina");
    expect(screen.queryByRole("button", { name: "Atrás" })).not.toBeInTheDocument();
  });

  it("jumps over the rest of a module", async () => {
    show(["gym", "travel"], ["gym.create", "gym.sections"]);
    await step("Crea tu rutina");
    press("Saltar Gym");
    expect(readTour()).toMatchObject({ at: 1 });
  });

  it.each([
    ["the close button", () => press("Salir del recorrido")],
    ["Escape", () => fireEvent.keyDown(document.body, { key: "Escape" }) && fireEvent.keyUp(document.body, { key: "Escape" })],
  ])("is left with %s, and remembered", async (_way, leave) => {
    show(["gym", "travel"], ["gym.create"]);
    await step("Crea tu rutina");
    leave();
    await waitFor(() => expect(readTour()).toMatchObject({ at: 0, running: false }));
  });

  it("waits for the page to finish loading", async () => {
    const page = show(["gym"], ["gym.sections"], <div aria-busy="true" />);
    await act(() => new Promise((done) => setTimeout(done, 300)));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    page.rerender(
      <main>
        <h1>Gym</h1>
        <p data-tour="gym.create" />
        <p data-tour="gym.sections" />
        <TourStage tour={readTour()!} />
      </main>,
    );
    await step("Crea tu rutina");
  });

  it("takes everything with it when the page changes", async () => {
    const page = show(["gym"], ["gym.create"]);
    await step("Crea tu rutina");
    page.unmount();
    expect(document.body.className).not.toContain("driver");
    expect(readTour()).toMatchObject({ running: true });
  });

  it("stays still for whoever asked for less motion", async () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = vi.fn((query: string) => ({ matches: query.includes("reduce") })) as never;
    show(["gym"], ["gym.create"]);
    await step("Crea tu rutina");
    expect(document.body).toHaveClass("driver-simple");
    window.matchMedia = matchMedia;
  });
});

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ModuleChooser } from "@/app/(onboarding)/bienvenida/ModuleChooser";
import type { ModuleSwitch } from "@/lib/tour/choice";
import { readTour, resetTourMemory } from "@/lib/tour/progress";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const calls: [string, unknown][] = [];
let failing = false;

beforeEach(() => {
  localStorage.clear();
  resetTourMemory();
  calls.length = 0;
  failing = false;
  router.push.mockClear();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push([url.replace("/api/proxy", ""), JSON.parse(init.body as string)]);
    return failing
      ? new Response('{"type":"internal","title":"Falló"}', { status: 500 })
      : new Response(null, { status: 204 });
  });
});
afterEach(cleanup);

const mine = (key: string): ModuleSwitch => ({ key, scope: "personal", enabled: true, can_edit: true });
const home = (key: string, can_edit: boolean, enabled = true): ModuleSwitch => ({
  key, scope: "household", enabled, can_edit,
});
const ADMIN = [mine("finances"), mine("gym"), mine("travel"), home("pot", true), home("chores", true)];

const show = (modules: ModuleSwitch[], isNew = true) =>
  render(<ModuleChooser userId="ana" modules={modules} isNew={isNew} />);
const box = (name: RegExp) => screen.getByRole("checkbox", { name });
const start = () => fireEvent.click(screen.getByRole("button", { name: /^Empezar/ }));

describe("choosing the modules", () => {
  it("explains each one, and asks someone new for their own", () => {
    show(ADMIN);
    expect(box(/Gym/)).not.toBeChecked();
    expect(box(/Gym/)).toHaveAccessibleDescription("Tus rutinas, cada entrenamiento y tu progreso.");
    expect(box(/Pozo/)).toBeChecked();
  });

  it("switches off what was not wanted, closes the welcome and tours the rest", async () => {
    show(ADMIN);
    fireEvent.click(box(/Gym/));
    start();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/personal/gym"));
    expect(calls).toEqual([
      ["/modules/finances", { enabled: false }],
      ["/modules/travel", { enabled: false }],
      ["/me/welcome", { state: "done" }],
    ]);
    expect(readTour()).toMatchObject({ modules: ["gym", "pot", "chores"], running: true });
  });

  it("switches nothing off for someone who already used them", async () => {
    show(ADMIN, false);
    start();
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(calls).toEqual([["/me/welcome", { state: "done" }]]);
  });

  it("chooses every one of a group's at once", () => {
    show(ADMIN);
    fireEvent.click(screen.getByRole("button", { name: "Elegir todos" }));
    expect(box(/Resumen/)).toBeChecked();
    expect(box(/Viajes/)).toBeChecked();
  });

  it("cannot go on with nothing chosen", () => {
    show([mine("gym")]);
    expect(screen.getByRole("button", { name: /^Empezar/ })).toBeDisabled();
    expect(screen.getByText("Elige al menos un módulo.")).toBeInTheDocument();
  });

  it("only tells a member which of the household's are active", () => {
    show([mine("gym"), home("pot", false), home("chores", false, false)]);
    const household = screen.getByRole("region", { name: "En tu hogar" });
    expect(within(household).getByText("Pozo")).toBeInTheDocument();
    expect(within(household).queryByText("Tareas")).not.toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  });

  it("can be skipped with everything left on", async () => {
    show(ADMIN);
    fireEvent.click(screen.getByRole("button", { name: "Saltar" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/"));
    expect(calls).toEqual([["/me/welcome", { state: "done" }]]);
    expect(readTour()).toBeNull();
  });

  it("stays with the choice when it could not be saved", async () => {
    failing = true;
    show(ADMIN);
    fireEvent.click(box(/Gym/));
    start();
    expect(await screen.findByRole("alert")).toHaveTextContent("No pudimos guardar");
    expect(box(/Gym/)).toBeChecked();
    expect(router.push).not.toHaveBeenCalled();
    expect(readTour()).toBeNull();
  });

  it("does not show a module it cannot explain", () => {
    show([mine("gym"), mine("habits")]);
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  });
});

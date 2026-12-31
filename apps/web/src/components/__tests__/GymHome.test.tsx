import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Routine } from "@/lib/gym/routineDraft";

const push = vi.fn();
const prefetch = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, prefetch }) }));

import { clearGymStorage, entriesOf, start } from "@/lib/gym/sessionStore";
import { startFree, startRoutine } from "@/lib/gym/session";
import { apiSession, apiSet, lastTime, planned, routineLine } from "@/test/gymSession";

import { GymHome } from "../gym/GymHome";
import { GymSync } from "../gym/GymSync";
import { gymServer } from "@/test/gymServer";
import { user } from "@/test/gymUser";

const routine = (id: string, name: string, weekday: number | null): Routine => ({
  id, name, weekday, notes: null,
  exercises: [
    routineLine({
      exercise_key: "Curl", name: "Curl de bíceps con mancuernas", equipment: "dumbbell",
      planned_sets: Array(3).fill(planned({ weight_g: 7938 })), rir_min: null, rir_max: null,
      rest_seconds: null,
    }),
  ],
});

// A Wednesday.
const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <GymSync userId="u1"><GymHome today="2026-12-30" /></GymSync>
    </QueryClientProvider>,
  );

describe("the gym's first page", () => {
  beforeEach(() => {
    push.mockReset();
    clearGymStorage();
  });

  it("shows today's routine and the week from Monday to Sunday", async () => {
    gymServer({ routines: [routine("w", "Espalda", 2), routine("m", "Empuje", 0), routine("x", "Extra", null)] });
    open();

    const today = await screen.findByRole("region", { name: "Hoy, miércoles" });
    expect(within(today).getByText("Espalda")).toBeInTheDocument();
    expect(within(today).getByText("3 × 8–12 · 17,5 lb")).toBeInTheDocument();

    const week = screen.getByRole("region", { name: "Tu semana" });
    const days = within(week).getAllByRole("listitem").map((li) => li.textContent);
    expect(days).toHaveLength(7);
    expect(days[0]).toMatch(/^Lunes.*Empuje/);
    expect(days[6]).toMatch(/^Domingo/);
    expect(within(week).getByRole("link", { name: /Lunes/ })).toHaveAttribute(
      "href", "/personal/gym/rutinas/m",
    );
    expect(within(screen.getByRole("region", { name: "Sin día" })).getByRole("link", { name: /Extra/ }))
      .toHaveAttribute("href", "/personal/gym/rutinas/x");
  });

  it("shows how each exercise of today is done", async () => {
    gymServer({ routines: [routine("w", "Espalda", 2)] });
    open();
    const today = await screen.findByRole("region", { name: "Hoy, miércoles" });
    const drawing = await within(today).findByRole("button", {
      name: "Ver cómo se hace Curl de bíceps con mancuernas",
    });
    expect(drawing.querySelector("img")!.src).toMatch(/muscle\/biceps-brachii\.webp$/);
    await user.click(drawing);
    expect(screen.getByRole("dialog", { name: "Curl de bíceps con mancuernas" })).toHaveTextContent("Bíceps");
    expect(push).not.toHaveBeenCalled();
  });

  it("starts a routine on the free day that was touched", async () => {
    gymServer({ routines: [routine("m", "Empuje", 0)] });
    open();
    await user.click(await screen.findByRole("button", { name: "Crear rutina para el martes" }));
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/personal\/gym\/rutinas\/[0-9a-f-]{36}\?nueva=1&dia=1$/));
  });

  it("invites to create the first routine", async () => {
    gymServer();
    open();
    await user.click(await screen.findByRole("button", { name: "Crear rutina" }));
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/\?nueva=1$/));
    expect(screen.getByRole("link", { name: "Importar" })).toHaveAttribute(
      "href", "/personal/gym/importar",
    );
    expect(screen.queryByRole("region", { name: "Tu semana" })).toBeNull();
  });

  it("switches between lb and kg, and goes back when it is not saved", async () => {
    const server = gymServer({ routines: [routine("w", "Espalda", 2)] });
    open();
    await screen.findByText("3 × 8–12 · 17,5 lb");
    await user.click(screen.getByRole("radio", { name: "kg" }));
    expect(await screen.findByText("3 × 8–12 · 7,94 kg")).toBeInTheDocument();
    expect(server.unit).toBe("kg");

    server.fail = "offline";
    await user.click(screen.getByRole("radio", { name: "lb" }));
    expect(await screen.findByText("3 × 8–12 · 7,94 kg")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "kg" })).toBeChecked();
  });

  it("starts today's routine filled with the last time", async () => {
    const today = routine("w", "Espalda", 2);
    today.exercises[0].last_time = lastTime(apiSet({ weight_g: 9072, reps: 11 }));
    gymServer({ routines: [today] });
    open();
    await user.click(await screen.findByRole("button", { name: "Empezar" }));

    const [entry] = entriesOf("u1");
    expect(entry.session).toMatchObject({ name: "Espalda", routineId: "w" });
    expect(entry.session.lines[0].sets.map((s) => [s.weight_g, s.reps])).toEqual([[9072, 11], [7938, 8], [7938, 8]]);
    expect(push).toHaveBeenCalledWith(`/personal/gym/sesion/${entry.session.id}`);
  });

  it.each([["m", "Empuje", 0], ["x", "Extra", null]] as const)(
    "starts one of another day or of none, today: %s",
    async (id, name, weekday) => {
      const server = gymServer({ routines: [routine("w", "Espalda", 2), routine(id, name, weekday)] });
      open();
      await user.click(await screen.findByRole("button", { name: `Empezar ${name}` }));
      const [entry] = entriesOf("u1");
      expect(entry.session).toMatchObject({ name, routineId: id, finishedAt: null });
      expect(entry.session.lines[0].sets).toHaveLength(3);
      expect(Date.now() - Date.parse(entry.session.startedAt)).toBeLessThan(60_000);
      expect(push).toHaveBeenCalledWith(`/personal/gym/sesion/${entry.session.id}`);
      expect(screen.getByRole("link", { name: new RegExp(`^(?!Continuar).*${name}`) })).toHaveAttribute(
        "href", `/personal/gym/rutinas/${id}`,
      );
      expect(server.calls.some((c) => c.method === "PUT" && c.path.startsWith("/routines"))).toBe(false);
    },
  );

  it("never opens two, however fast the touches are", async () => {
    gymServer({ routines: [routine("w", "Espalda", 2), routine("m", "Empuje", 0)] });
    open();
    const first = await screen.findByRole("button", { name: "Empezar Empuje" });
    const second = screen.getByRole("button", { name: "Empezar Espalda" });
    act(() => {
      first.click();
      second.click();
      first.click();
    });
    const entries = entriesOf("u1");
    expect(entries.map(({ session }) => session.name)).toEqual(["Empuje"]);
    expect(new Set(push.mock.calls.flat())).toEqual(new Set([`/personal/gym/sesion/${entries[0].session.id}`]));
  });

  it("does not start a routine without exercises", async () => {
    gymServer({ routines: [{ ...routine("m", "Empuje", 0), exercises: [] }] });
    open();
    expect(await screen.findByRole("button", { name: "Empezar Empuje" })).toBeDisabled();
  });

  it("starts a free session, also without any routine", async () => {
    gymServer();
    open();
    await user.click(await screen.findByRole("button", { name: "Entrenamiento libre" }));
    expect(entriesOf("u1")[0].session).toMatchObject({ name: "Entrenamiento libre", routineId: null });
  });

  it("offers to go on instead of starting another", async () => {
    const server = gymServer({ routines: [routine("w", "Espalda", 2), routine("x", "Extra", null)] });
    start("u1", startRoutine("s1", routine("w", "Espalda", 2), new Date()));
    server.api.offline = true;
    open();
    const card = await screen.findByRole("region", { name: "En curso" });
    expect(within(card).getByText("0 de 3 series")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Continuar" })).toHaveAttribute("href", "/personal/gym/sesion/s1");
    await screen.findByRole("region", { name: "Hoy, miércoles" });
    expect(screen.queryByRole("button", { name: /^Empezar/ })).toBeNull();
    // The card, today's, its row of the week and the one without a day.
    const links = screen.getAllByRole("link", { name: /^Continuar/ });
    expect(links.map((link) => link.getAttribute("href"))).toEqual(Array(4).fill("/personal/gym/sesion/s1"));
    expect(screen.queryByRole("button", { name: "Entrenamiento libre" })).toBeNull();
  });

  it("finds the one opened on another device, unless it was finished here", async () => {
    const server = gymServer();
    server.api.sessions.set("far", apiSession({ id: "far" }));
    const { unmount } = open();
    expect(await screen.findByRole("link", { name: "Continuar" })).toHaveAttribute("href", "/personal/gym/sesion/far");
    unmount();

    server.api.fail = { status: 503, type: "x", title: "x" };
    start("u1", { ...startFree("far", new Date()), finishedAt: new Date().toISOString() });
    server.api.offline = false;
    open();
    expect(await screen.findByRole("button", { name: "Entrenamiento libre" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Continuar" })).toBeNull();
  });
});

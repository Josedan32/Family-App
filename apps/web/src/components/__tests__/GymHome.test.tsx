import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Routine } from "@/lib/gym/routineDraft";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { GymHome } from "../gym/GymHome";
import { gymServer } from "@/test/gymServer";
import { user } from "@/test/gymUser";

const routine = (id: string, name: string, weekday: number | null): Routine => ({
  id, name, weekday, notes: null,
  exercises: [
    {
      exercise_key: "Curl", custom_exercise_id: null, name: "Curl de bíceps con mancuernas",
      measure: "reps", equipment: "dumbbell", sets: 3, target_min: 8, target_max: 12, rir_min: null,
      rir_max: null, failure_sets: 0, rest_seconds: null, start_weight_g: 7938, note: null,
    },
  ],
});

// A Wednesday.
const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <GymHome today="2026-12-30" />
    </QueryClientProvider>,
  );

describe("the gym's first page", () => {
  beforeEach(() => push.mockReset());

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
});

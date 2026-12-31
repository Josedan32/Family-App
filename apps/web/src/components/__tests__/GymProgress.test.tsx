import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import type { Progress } from "@/lib/gym/progress";
import { gymServer } from "@/test/gymServer";
import { user } from "@/test/gymUser";

import { GymProgress } from "../gym/GymProgress";
import { GymSync } from "../gym/GymSync";

const WEEKS: Progress["weeks"] = [
  { starts_on: "2026-12-14", sessions: 2, muscles: [{ muscle: "chest", sets: 6 }, { muscle: "triceps", sets: 3.5 }] },
  { starts_on: "2026-12-21", sessions: 0, muscles: [] },
  { starts_on: "2026-12-28", sessions: 1, muscles: [{ muscle: "lats", sets: 10 }, { muscle: "biceps", sets: 0.5 }] },
];
const RECORDS: Progress["records"] = [{
  session_id: "s1", performed_on: "2026-12-29", exercise_key: "Bench", custom_exercise_id: null,
  name: "Press de banca con barra", weight_g: 52163, reps: 6, seconds: null,
  bests: [
    { kind: "weight", weight_g: 52163, reps: 6, seconds: null, estimated_1rm_g: null },
    { kind: "one_rep_max", weight_g: 52163, reps: 6, seconds: null, estimated_1rm_g: 62596 },
  ],
}];

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <GymSync userId="u1"><GymProgress /></GymSync>
    </QueryClientProvider>,
  );
const muscles = () => within(screen.getByRole("list", { name: "Músculos" }));
const onBody = (name: string) => document.querySelectorAll(`[data-muscle="${name}"]`);

describe("the gym's progress", () => {
  beforeEach(() => push.mockReset());

  it("opens on this week, and shows the one that is touched", async () => {
    gymServer().progress = { weeks: WEEKS, records: [] };
    open();
    const bars = await screen.findByRole("region", { name: "Entrenamientos por semana" });
    expect(await within(bars).findByTestId("week-figure")).toHaveTextContent("28 dic 2026 – 3 ene 20271 entrenamiento");
    expect(within(bars).getAllByRole("button", { name: /:/ }).map((b) => b.getAttribute("aria-label"))).toEqual([
      "14 dic – 20 dic 2026: 2 entrenamientos", "21 dic – 27 dic 2026: 0 entrenamientos",
      "28 dic 2026 – 3 ene 2027: 1 entrenamiento",
    ]);
    expect(muscles().getAllByRole("listitem")).toHaveLength(2);
    expect(within(screen.getByRole("list", { name: "Sin trabajar" })).getAllByRole("listitem")).toHaveLength(15);
    const summary = within(screen.getByRole("region", { name: "Resumen de la semana" }));
    expect(summary.getByText("Series", { selector: "dt" }).nextElementSibling).toHaveTextContent("10,5");
    expect(summary.getByText("Músculos", { selector: "dt" }).nextElementSibling).toHaveTextContent("2 de 17");
    expect(muscles().getAllByRole("listitem")[0]).toHaveTextContent("Dorsales10 series");
    expect(muscles().getAllByRole("listitem")[1]).toHaveTextContent("Bíceps0,5 series");
    expect(onBody("lats")[0]).toHaveAttribute("data-level", "3");
    expect(onBody("chest")[0]).toHaveAttribute("data-level", "0");

    expect(within(bars).getByRole("button", { name: "Semana siguiente" })).toBeDisabled();
    await user.click(within(bars).getByRole("button", { name: "Semana anterior" }));
    expect(within(bars).getByTestId("week-figure")).toHaveTextContent("21 dic – 27 dic 20260 entrenamientos");
    await user.click(within(bars).getByRole("button", { name: /^14 dic/ }));
    expect(within(bars).getByTestId("week-figure")).toHaveTextContent("2 entrenamientos");
    expect(muscles().getAllByRole("listitem")[1]).toHaveTextContent("Tríceps3,5 series");
    expect(onBody("chest")[0]).toHaveAttribute("data-level", "2");
    expect(onBody("triceps")).toHaveLength(2);
  });

  it("leads from a muscle to its exercises, by the body and by the list", async () => {
    gymServer().progress = { weeks: WEEKS, records: [] };
    open();
    expect(await screen.findByRole("link", { name: /^Dorsales/ })).toHaveAttribute(
      "href", "/personal/gym/ejercicios?musculo=lats",
    );
    fireEvent.click(onBody("chest")[0]);
    expect(push).toHaveBeenCalledWith("/personal/gym/ejercicios?musculo=chest");
  });

  it("tells each record in the unit chosen, with its day and its exercise", async () => {
    const server = gymServer({ unit: "lb" });
    server.progress = { weeks: WEEKS, records: RECORDS };
    const { unmount } = open();
    let records = within(await screen.findByRole("region", { name: "Récords" }));
    expect(await records.findByText("115 lb × 6")).toBeInTheDocument();
    expect(records.getByText("138 lb")).toBeInTheDocument();
    expect(records.getByText("Martes 29 dic")).toBeInTheDocument();
    expect(records.getByRole("link", { name: "Press de banca con barra" })).toHaveAttribute(
      "href", "/personal/gym/ejercicios/Bench",
    );
    unmount();
    server.unit = "kg";
    open();
    records = within(await screen.findByRole("region", { name: "Récords" }));
    expect(await records.findByText("52,16 kg × 6")).toBeInTheDocument();
    expect(records.getAllByRole("listitem")).toHaveLength(1);
  });

  it("explains why there are no records", async () => {
    gymServer().progress = { weeks: WEEKS, records: [] };
    open();
    expect(await screen.findByText(/La primera vez de un ejercicio no cuenta/)).toBeInTheDocument();
  });

  it("offers to try again when it does not load", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ type: "internal_error", title: "Error" }, { status: 500 }));
    open();
    expect(await screen.findByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });
});

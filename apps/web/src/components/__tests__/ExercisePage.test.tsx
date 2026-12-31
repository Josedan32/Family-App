import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import type { ExerciseProgress } from "@/lib/gym/progress";
import { gymServer } from "@/test/gymServer";
import { user } from "@/test/gymUser";

import { ExercisePage } from "../gym/ExercisePage";
import { GymSync } from "../gym/GymSync";

const LB = 453.59237;
const lb = (pounds: number) => Math.round(pounds * LB);
const lift = (pounds: number | null, reps: number) => ({
  weight_g: pounds === null ? null : lb(pounds), reps, seconds: null,
});
const time = (
  id: string, day: string, oneRepMax: number | null, ...sets: ReturnType<typeof lift>[]
): ExerciseProgress["sessions"][number] => ({
  session_id: id, performed_on: day, best: sets[0], sets,
  estimated_1rm_g: oneRepMax === null ? null : lb(oneRepMax),
});
const TIMES = [
  time("a", "2026-12-01", 114, lift(90, 8), lift(90, 7)),
  time("b", "2026-12-08", null, lift(95, 15)),
  time("c", "2026-12-29", 138, lift(115, 6)),
];

function open(ref = "Bench") {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <GymSync userId="u1"><ExercisePage exerciseRef={ref} /></GymSync>
    </QueryClientProvider>,
  );
}
async function chart() {
  const panel = await screen.findByRole("region", { name: "Tu progreso" });
  await waitFor(() => expect(panel).not.toHaveAttribute("aria-busy"));
  return panel;
}

describe("the page of an exercise", () => {
  it("shows how it is done, with no English", async () => {
    gymServer();
    open();
    expect(await screen.findByRole("heading", { level: 1, name: "Press de banca con barra" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Inicio de Press de banca con barra" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Final de Press de banca con barra" })).toBeInTheDocument();
    expect(screen.getByText("Pecho, Hombros")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Instrucciones" })).toBeInTheDocument();
    expect(screen.getByText("Baja la barra.")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("Bench");
  });

  it("leaves out the instructions of one that has none, without a hole", async () => {
    gymServer();
    open("Pulldown");
    await screen.findByRole("heading", { level: 1, name: "Jalón al pecho" });
    expect(screen.queryByRole("heading", { name: "Instrucciones" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Consejos" })).toBeNull();
    expect(document.body).not.toHaveTextContent(/Aún no tiene/);
    expect(document.body).not.toHaveTextContent("Pulldown");
  });

  it("charts the estimate, skips the times without one, and changes to the weight", async () => {
    gymServer().exerciseProgress = { measured_by: "weight", sessions: TIMES, records: [] };
    open();
    const panel = within(await chart());
    // 115 × (1 + 6 / 30) = 138, the last one.
    expect(panel.getByTestId("point-figure")).toHaveTextContent("Martes 29 dic138 lb");
    expect(panel.getAllByRole("row").slice(1).map((r) => r.textContent)).toEqual([
      "1 dic 2026114 lb", "29 dic 2026138 lb",
    ]);
    expect(panel.getByRole("radio", { name: "1RM estimado" })).toHaveAttribute("aria-checked", "true");
    await user.click(panel.getByRole("radio", { name: "Peso" }));
    expect(panel.getByTestId("point-figure")).toHaveTextContent("Martes 29 dic115 lb");
    expect(panel.getAllByRole("row")).toHaveLength(4);
  });

  it("tells the point that is nearest to the finger", async () => {
    gymServer().exerciseProgress = { measured_by: "weight", sessions: TIMES, records: [] };
    open();
    const panel = within(await chart());
    const plot = panel.getByTestId("plot");
    plot.getBoundingClientRect = () => ({ left: 0, width: 300 }) as DOMRect;
    fireEvent.pointerMove(plot, { clientX: 20 });
    expect(panel.getByTestId("point-figure")).toHaveTextContent("Martes 1 dic114 lb");
  });

  it.each([
    [0, "Entrénalo dos veces y verás aquí tu progreso."],
    [1, "Un entrenamiento más y verás aquí tu progreso."],
  ])("with %d trainings says so instead of an empty chart", async (count, message) => {
    gymServer().exerciseProgress = { measured_by: "weight", sessions: TIMES.slice(0, count), records: [] };
    open();
    const panel = within(await chart());
    expect(panel.getByText(message)).toBeInTheDocument();
    expect(panel.queryByTestId("plot")).toBeNull();
    expect(panel.queryByRole("radiogroup")).toBeNull();
  });

  it("starts with the weight when there are not two estimates, and explains the other", async () => {
    gymServer().exerciseProgress = {
      measured_by: "weight", sessions: [TIMES[1], TIMES[2]], records: [],
    };
    open();
    const panel = within(await chart());
    expect(panel.getByTestId("point-figure")).toHaveTextContent("115 lb");
    await user.click(panel.getByRole("radio", { name: "1RM estimado" }));
    expect(panel.getByText("Se calcula con series de 1 a 12 reps. Aún no hay dos entrenamientos así.")).toBeInTheDocument();
  });

  it("follows the reps without weight and the seconds of a timed one", async () => {
    const server = gymServer();
    server.exerciseProgress = {
      measured_by: "reps", records: [],
      sessions: [time("a", "2026-12-01", null, lift(null, 9)), time("b", "2026-12-08", null, lift(null, 12))],
    };
    const { unmount } = open();
    expect(within(await chart()).getByTestId("point-figure")).toHaveTextContent("12 reps");
    unmount();
    const hold = (seconds: number) => ({ weight_g: null, reps: null, seconds });
    server.exerciseProgress = {
      measured_by: "seconds", records: [],
      sessions: [40, 55].map((s, i) => ({
        session_id: `${s}`, performed_on: `2026-12-0${i + 1}`, best: hold(s), estimated_1rm_g: null, sets: [hold(s)],
      })),
    };
    open("Plank");
    expect(within(await chart()).getByTestId("point-figure")).toHaveTextContent("55 seg");
    expect(within(await chart()).queryByRole("radiogroup")).toBeNull();
  });

  it("lists the last sets, newest first, each leading to its training", async () => {
    gymServer().exerciseProgress = { measured_by: "weight", sessions: TIMES, records: [] };
    open();
    const last = within(await screen.findByRole("region", { name: "Últimas series" }));
    expect(last.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Martes 29 dic115 × 6", "/personal/gym/sesion/c"],
      ["Martes 8 dic95 × 15", "/personal/gym/sesion/b"],
      ["Martes 1 dic90 × 8 · 90 × 7", "/personal/gym/sesion/a"],
    ]);
  });

  it("shows the records that stand, each with its day, in the unit chosen", async () => {
    const server = gymServer({ unit: "kg" });
    server.exerciseProgress = {
      measured_by: "weight", sessions: TIMES,
      records: [
        { kind: "weight", ...lift(115, 6), estimated_1rm_g: null, performed_on: "2026-12-29" },
        { kind: "one_rep_max", ...lift(115, 6), estimated_1rm_g: lb(138), performed_on: "2026-12-29" },
        { kind: "reps", ...lift(90, 8), estimated_1rm_g: null, performed_on: "2026-12-01" },
      ],
    };
    open();
    const records = within(await screen.findByRole("region", { name: "Récords" }));
    expect(await records.findByText("52,16 kg × 6")).toBeInTheDocument();
    expect(records.getByText("62,6 kg")).toBeInTheDocument();
    expect(records.getByText("40,82 kg × 8")).toBeInTheDocument();
    expect(records.getByText("1 dic 2026")).toBeInTheDocument();
  });

  it("says when it does not exist", async () => {
    gymServer();
    open("nada");
    expect(await screen.findByText("Este ejercicio no existe.")).toBeInTheDocument();
  });
});

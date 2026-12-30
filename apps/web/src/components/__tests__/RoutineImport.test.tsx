import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Routine } from "@/lib/gym/routineDraft";
import { gymServer } from "@/test/gymServer";
import { planned } from "@/test/gymSession";
import { user } from "@/test/gymUser";
import { ROUTINE_CSV } from "@/test/routineCsv";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { RoutineImport } from "../gym/RoutineImport";

const monday: Routine = { id: "m", name: "Vieja", weekday: 0, notes: null, exercises: [] };

async function load(text: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RoutineImport />
    </QueryClientProvider>,
  );
  const input = await screen.findByLabelText("Archivo CSV");
  fireEvent.change(input, { target: { files: [new File([text], "rutina.csv", { type: "text/csv" })] } });
}
const writes = (server: ReturnType<typeof gymServer>) => server.calls.filter((c) => c.method !== "GET");

async function createOwn() {
  await user.click(screen.getByRole("button", { name: "Crear «Remo de la bisabuela» como propio" }));
  const form = await screen.findByRole("dialog", { name: "Crear ejercicio" });
  expect(within(form).getByLabelText("Nombre")).toHaveValue("Remo de la bisabuela");
  await user.selectOptions(within(form).getByLabelText("Músculo principal"), "middle_back");
  await user.click(within(form).getByRole("button", { name: "Usar" }));
}

describe("importing a routine", () => {
  beforeEach(() => push.mockReset());

  it("reviews first, and saves nothing until it is confirmed", async () => {
    const server = gymServer({ routines: [monday] });
    await load(ROUTINE_CSV);
    const doubts = await screen.findByRole("region", { name: "Por revisar" });
    // Asked once, although two days have it.
    expect(within(doubts).getAllByRole("listitem", { name: "Remo de la bisabuela" })).toHaveLength(1);
    expect(screen.getByText("El lunes ya tiene «Vieja». Esta quedará sin día.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Importar 2 rutinas" })).toBeDisabled();

    await createOwn();
    expect(screen.queryByRole("region", { name: "Por revisar" })).toBeNull();
    expect(writes(server)).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Importar 2 rutinas" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/personal/gym"));
    expect(server.custom).toHaveLength(1);
    const [, first, second] = server.routines;
    expect(first).toMatchObject({ name: "Lunes", weekday: null });
    expect(first.exercises.map((e) => e.name)).toEqual([
      "Press de banca con barra", "Jalón al pecho", "Remo de la bisabuela",
    ]);
    expect(first.exercises[1]).toMatchObject({
      planned_sets: [false, false, true].map((to_failure) => planned({ weight_g: 9072, to_failure })),
      rir_min: 1, rir_max: 2,
    });
    expect(second).toMatchObject({ name: "Jueves", weekday: 3 });
    expect(second.exercises[1].custom_exercise_id).toBe(first.exercises[2].custom_exercise_id);
  });

  it("goes on where it stopped when a save fails", async () => {
    const server = gymServer();
    await load(ROUTINE_CSV);
    await screen.findByRole("region", { name: "Por revisar" });
    await createOwn();
    server.fail = "offline";
    await user.click(screen.getByRole("button", { name: "Importar 2 rutinas" }));
    expect(await screen.findByText(/Revisa tu conexión/)).toBeInTheDocument();
    server.fail = null;
    server.failAfter = 2;
    await user.click(screen.getByRole("button", { name: "Importar 2 rutinas" }));
    expect(await screen.findByText(/Revisa tu conexión/)).toBeInTheDocument();
    expect(server.routines).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Importar 2 rutinas" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(server.routines).toHaveLength(2);
    expect(server.custom).toHaveLength(1);
  });

  it("asks for the sets it could not read", async () => {
    const server = gymServer();
    await load("Día,Ejercicio,Series\nViernes,Jalón al pecho,3-4");
    expect(await screen.findByRole("button", { name: "Importar 1 rutina" })).toBeDisabled();
    await user.type(screen.getByLabelText("Series de Jalón al pecho"), "4");
    await user.click(screen.getByRole("button", { name: "Importar 1 rutina" }));
    await waitFor(() => expect(server.routines).toHaveLength(1));
    expect(server.routines[0].exercises[0]).toMatchObject({
      planned_sets: [{}, {}, {}, {}], note: "Series: 3-4",
    });
  });

  it("lets the member choose among the most alike", async () => {
    const server = gymServer();
    await load("Día,Ejercicio,Series\nViernes,Zancada,3");
    const doubts = await screen.findByRole("region", { name: "Por revisar" });
    await user.click(within(doubts).getByRole("button", { name: /^Zancada 1Cuádriceps/ }));
    await user.click(screen.getByRole("button", { name: "Importar 1 rutina" }));
    await waitFor(() => expect(server.routines).toHaveLength(1));
    expect(server.routines[0].exercises[0].exercise_key).toBe("Leg_1");
  });

  it("changes a match by hand", async () => {
    gymServer();
    await load("Día,Ejercicio,Series\nViernes,Jalón al pecho,3");
    await user.click(await screen.findByRole("button", { name: "Cambiar Jalón al pecho" }));
    const picker = await screen.findByRole("dialog", { name: "Elegir ejercicio" });
    await user.click(await within(picker).findByRole("button", { name: /^Curl/ }));
    expect(screen.getByRole("button", { name: "Cambiar Curl de bíceps con mancuernas" })).toBeInTheDocument();
  });

  it("explains a file it cannot use, and takes another one", async () => {
    gymServer();
    await load("Fecha,Valor\n1,2");
    expect(await screen.findByText("Falta la columna Día.")).toBeInTheDocument();
    expect(screen.getByLabelText("Archivo CSV")).toBeInTheDocument();
  });
});

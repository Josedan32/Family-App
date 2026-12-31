import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", async () => ({
  useRouter: () => ({ push }),
  useSearchParams: (await import("@/test/browserSearch")).useBrowserSearch,
}));

import { startRoutine } from "@/lib/gym/session";
import { clearGymStorage, entriesOf, readEntry, start, updateEntry } from "@/lib/gym/sessionStore";
import { gymServer } from "@/test/gymServer";
import { apiLine, apiSession, apiSet, lastTime, PLANK, planned, routineLine, routineOf } from "@/test/gymSession";
import { user } from "@/test/gymUser";

import { GymSync } from "../gym/GymSync";
import { SessionPage } from "../gym/SessionPage";
import { KEYS } from "../gym/useGym";

const ROUTINE = routineOf(
  routineLine({ last_time: lastTime(apiSet({ rir: 2 }), apiSet({ weight_g: 22680 })) }),
  routineLine({
    ...PLANK, planned_sets: [planned({ target_min: 30, target_max: 30, weight_g: null })],
    rir_min: null, rir_max: null, rest_seconds: null,
  }),
);

function open(id = "s1", client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={client}>
      <GymSync userId="u1"><SessionPage id={id} /></GymSync>
    </QueryClientProvider>,
  );
}
const begin = () => start("u1", startRoutine("s1", ROUTINE, new Date()));
const card = (name: string) => within(screen.getByRole("listitem", { name }));
const PRESS = "Press de banca con barra";
const press = () => card(PRESS);
const mine = () => readEntry("u1", "s1")!.session;
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

beforeEach(() => {
  push.mockReset();
  clearGymStorage();
  window.history.pushState(null, "", "/personal/gym/sesion/s1");
});
afterEach(() => vi.useRealTimers());

describe("training", () => {
  it("shows a row for each set: its last time, its goal and its values", () => {
    gymServer();
    begin();
    open();
    expect(press().getByText("RIR 1–2 · Descanso 1:30")).toBeInTheDocument();
    const table = within(press().getByRole("table"));
    expect(table.getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
      "Serie", "Última vez", "Peso (lb)", "Reps", "Hecha",
    ]);
    const cells = table.getAllByRole("row").slice(1)
      .map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent));
    expect(cells.map((row) => row[1])).toEqual(["45 × 8", "50 × 8", "—"]);
    expect(cells.map((row) => row[3])).toEqual(["8–12", "8–12", "8–12 al fallo"]);
    const weights = [1, 2, 3].map((n) => press().getByLabelText<HTMLInputElement>(`Peso (lb), serie ${n}`).value);
    expect(weights).toEqual(["45", "50", "45"]);
    expect(press().getByLabelText("Repeticiones, serie 1")).toHaveValue("8");
    expect(press().queryByLabelText(/RIR/)).toBeNull();
    expect(card("Plancha abdominal").getByLabelText("Segundos, serie 1")).toHaveValue("30");
  });

  it("marks a set with one touch and saves it by itself", async () => {
    const server = gymServer();
    begin();
    open();
    expect(screen.getByText("Pendiente")).toBeInTheDocument();
    await user.click(press().getByRole("button", { name: "Serie 1 hecha" }));
    expect(press().getByRole("button", { name: "Serie 1 hecha" })).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByText("Guardado", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(server.api.sessions.get("s1")!.exercises[0].sets[0]).toMatchObject({ weight_g: 20412, reps: 8, rir: null, done: true });
  });

  it("is not the open one anymore as soon as it is deleted", async () => {
    const server = gymServer();
    server.api.sessions.set("s1", apiSession());
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(KEYS.active, apiSession());
    open("s1", client);
    await user.click(await screen.findByRole("button", { name: "Eliminar entrenamiento" }));
    await user.click(screen.getByRole("button", { name: "Sí, eliminar" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/personal/gym"));
    expect(client.getQueryData(KEYS.active)).toBeNull();
  });

  it("shows how an exercise is done, and leaves its sets and the rest as they were", async () => {
    gymServer();
    begin();
    open();
    await user.click(press().getByRole("button", { name: "Serie 1 hecha" }));
    const before = readEntry("u1", "s1")!;
    await user.click(await press().findByRole("button", { name: `Ver cómo se hace ${PRESS}` }));
    const preview = screen.getByRole("dialog", { name: PRESS });
    expect(await within(preview).findByText("Baja la barra.")).toBeInTheDocument();
    await user.click(within(preview).getByRole("button", { name: "Cerrar" }));
    const after = readEntry("u1", "s1")!;
    expect(after.session).toEqual(before.session);
    expect(after.rest).toEqual(before.rest);
  });

  it("looks at another one before changing to it", async () => {
    gymServer();
    begin();
    open();
    // Of the plank's muscle there is no other; of the leg's, sixty.
    const leg = startRoutine("s1", routineOf(routineLine({ exercise_key: "Leg_0", name: "Zancada 0" })), new Date());
    act(() => {
      clearGymStorage();
      start("u1", leg);
    });
    await user.click(screen.getByRole("button", { name: "Opciones de Zancada 0" }));
    await user.click(screen.getByRole("button", { name: "Cambiar por otro" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Cambiar ejercicio" }));
    await user.click(await sheet.findByRole("button", { name: "Ver cómo se hace Zancada 1" }));
    const preview = screen.getByRole("dialog", { name: "Zancada 1" });
    expect(mine().lines[0].name).toBe("Zancada 0");
    await user.click(within(preview).getByRole("button", { name: "Cerrar" }));
    await user.click(sheet.getByRole("button", { name: /^Zancada 1Cuádriceps/ }));
    expect(mine().lines[0].name).toBe("Zancada 1");
  });

  it("keeps an icon in the place of the drawing while the catalog is not here", () => {
    gymServer().api.offline = true;
    begin();
    open();
    expect(press().queryByRole("button", { name: /^Ver cómo/ })).toBeNull();
    expect(press().getByRole("table")).toBeInTheDocument();
  });

  it("goes on without a signal", async () => {
    const server = gymServer();
    server.api.offline = true;
    begin();
    open();
    for (const set of [1, 2, 3]) await user.click(press().getByRole("button", { name: `Serie ${set} hecha` }));
    await wait(900);
    expect(screen.getByText("Pendiente")).toBeInTheDocument();
    server.api.offline = false;
    fireEvent(window, new Event("online"));
    expect(await screen.findByText("Guardado", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(server.api.sessions.get("s1")!.exercises[0].sets.every((s) => s.done)).toBe(true);
  });

  it("takes weights with a comma and steps them", async () => {
    gymServer();
    begin();
    open();
    const weight = press().getByLabelText("Peso (lb), serie 1");
    expect(weight).toHaveAttribute("inputmode", "decimal");
    // The steps wait for a weight to be typed in, and leave with the focus.
    expect(press().queryByRole("button", { name: "Sumar 5 lb" })).toBeNull();
    fireEvent.focus(weight);
    fireEvent.blur(weight);
    expect(press().queryByRole("button", { name: "Sumar 5 lb" })).toBeNull();
    fireEvent.focus(weight);
    fireEvent.change(weight, { target: { value: "47," } });
    expect(weight).toHaveValue("47,");
    fireEvent.change(weight, { target: { value: "47,5" } });
    expect(mine().lines[0].sets[0].weight_g).toBe(21546);
    await user.click(press().getByRole("button", { name: "Sumar 5 lb" }));
    await user.click(press().getByRole("button", { name: "Restar 2,5 lb" }));
    fireEvent.blur(weight);
    expect(weight).toHaveValue("50");
    fireEvent.focus(weight);
    fireEvent.change(weight, { target: { value: "x" } });
    fireEvent.blur(weight);
    expect(weight).toHaveValue("50");
    fireEvent.change(weight, { target: { value: "" } });
    expect(mine().lines[0].sets[0].weight_g).toBeNull();
  });

  it("says the plates of each side only with a barbell", async () => {
    gymServer({ unit: "kg" });
    begin();
    open();
    const weight = await press().findByLabelText("Peso (kg), serie 1");
    fireEvent.focus(weight);
    fireEvent.change(weight, { target: { value: "62,5" } });
    expect(press().getByText("Por lado: 20 + 1,25")).toBeInTheDocument();
    expect(press().getByRole("button", { name: "Sumar 1,25 kg" })).toBeInTheDocument();
    expect(card("Plancha abdominal").queryByText(/Por lado/)).toBeNull();
  });

  it("rests by the clock, not by counting", async () => {
    gymServer();
    begin();
    open();
    vi.useFakeTimers({ now: new Date("2026-12-30T23:00:00Z") });
    fireEvent.click(press().getByRole("button", { name: "Serie 1 hecha" }));
    expect(screen.getByRole("timer")).toHaveTextContent("1:30");
    fireEvent.click(screen.getByRole("button", { name: "Sumar 15 segundos" }));
    expect(screen.getByRole("timer")).toHaveTextContent("1:45");

    // Asleep for a minute: no tick ran, only the clock moved.
    vi.setSystemTime(new Date("2026-12-30T23:01:00Z"));
    fireEvent(document, new Event("visibilitychange"));
    expect(screen.getByRole("timer")).toHaveTextContent("0:45");

    const vibrate = vi.fn();
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { vibrate }));
    act(() => void vi.advanceTimersByTime(46_000));
    expect(screen.getByText("Descanso terminado")).toBeInTheDocument();
    expect(vibrate).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Listo" }));
    expect(screen.getByRole("timer")).toHaveTextContent("1:30");
    expect(screen.getByRole("button", { name: "Iniciar" })).toBeInTheDocument();
  });

  it("starts, pauses, goes on and starts over by hand", () => {
    gymServer();
    begin();
    open();
    vi.useFakeTimers({ now: new Date("2026-12-30T23:00:00Z") });
    const timer = () => screen.getByRole("timer");
    const touch = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    expect(timer()).toHaveTextContent("1:30");
    touch("Iniciar");
    act(() => void vi.advanceTimersByTime(30_000));
    expect(timer()).toHaveTextContent("1:00");
    touch("Pausar");
    act(() => void vi.advanceTimersByTime(30_000));
    expect(timer()).toHaveTextContent("1:00");
    touch("Seguir");
    act(() => void vi.advanceTimersByTime(10_000));
    expect(timer()).toHaveTextContent("0:50");
    touch("Reiniciar");
    expect(timer()).toHaveTextContent("1:30");
    touch("Saltar");
    expect(screen.getByRole("button", { name: "Iniciar" })).toBeInTheDocument();
  });

  it("takes another time, only for that exercise and that day", async () => {
    const server = gymServer({ routines: [ROUTINE] });
    begin();
    open();
    const choose = async () => {
      await user.click(screen.getByRole("button", { name: /^Cambiar el descanso/ }));
      return within(await screen.findByRole("dialog", { name: "Descanso" }));
    };
    let sheet = await choose();
    expect(["1:00", "1:30", "2:00", "3:00"].map((name) => sheet.getByRole("button", { name }).getAttribute("aria-pressed")))
      .toEqual(["false", "true", "false", "false"]);
    await user.click(sheet.getByRole("button", { name: "2:00" }));
    expect(screen.getByRole("timer")).toHaveTextContent("2:00");
    expect(mine().lines.map((l) => l.rest_seconds)).toEqual([120, null]);

    sheet = await choose();
    fireEvent.change(sheet.getByLabelText("Minutos"), { target: { value: "2" } });
    fireEvent.change(sheet.getByLabelText("Segundos"), { target: { value: "30" } });
    await user.click(sheet.getByRole("button", { name: "Usar 2:30" }));
    await user.click(press().getByRole("button", { name: "Serie 1 hecha" }));
    expect(screen.getByRole("timer")).toHaveTextContent(/2:(30|29)/);
    expect(server.calls.some((c) => c.method === "PUT" && c.path.startsWith("/routines"))).toBe(false);
  });

  it("does not rest after the last set, and rests as before without a rest in the plan", async () => {
    gymServer();
    begin();
    open();
    await user.click(card("Plancha abdominal").getByRole("button", { name: "Serie 1 hecha" }));
    expect(screen.getByRole("button", { name: "Pausar" })).toBeInTheDocument();
    for (const set of [1, 2, 3]) await user.click(press().getByRole("button", { name: `Serie ${set} hecha` }));
    expect(screen.queryByRole("button", { name: "Pausar" })).toBeNull();
  });

  it("keeps the screen on while it trains", async () => {
    const release = vi.fn(async () => undefined);
    const request = vi.fn(async () => ({ release }));
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { wakeLock: { request } }));
    gymServer();
    begin();
    const { unmount } = open();
    await wait(0);
    expect(request).toHaveBeenCalledWith("screen");
    unmount();
    await wait(0);
    expect(release).toHaveBeenCalled();
  });
});

describe("changing the plan of that day", () => {
  const options = async (name = PRESS) => {
    await user.click(card(name).getByRole("button", { name: `Opciones de ${name}` }));
    return within(await screen.findByRole("dialog", { name }));
  };

  it("adds and removes sets, and changes their kind", async () => {
    gymServer();
    begin();
    open();
    await user.click(press().getByRole("button", { name: "Agregar serie" }));
    expect(press().getByLabelText("Peso (lb), serie 4")).toHaveValue("45");
    fireEvent.change(press().getByLabelText("Peso (lb), serie 4"), { target: { value: "60" } });
    expect(mine().lines[0].sets.map((s) => s.weight_g)).toEqual([20412, 22680, 20412, 27216]);
    await user.click(press().getByRole("button", { name: "Opciones de la serie 1" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Serie 1" }));
    await user.click(sheet.getByRole("radio", { name: "Calentamiento" }));
    expect(mine().lines[0].sets[0].kind).toBe("warmup");
    fireEvent.change(sheet.getByLabelText("RIR de la serie 1"), { target: { value: "2" } });
    expect(mine().lines[0].sets.map((s) => s.rir)).toEqual([2, null, null, null]);
    await user.click(sheet.getByRole("button", { name: "Quitar serie" }));
    expect(mine().lines[0].sets).toHaveLength(3);
  });

  it("skips an exercise and takes it up again", async () => {
    gymServer();
    begin();
    open();
    await user.click((await options()).getByRole("button", { name: "Saltar" }));
    expect(press().getByText("Saltado")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Terminar" })).toBeInTheDocument();
    await user.click(press().getByRole("button", { name: "Retomar" }));
    expect(mine().lines[0].sets).toHaveLength(3);
  });

  it("swaps it for another of the same muscle only", async () => {
    const server = gymServer();
    server.custom = [
      { id: "own", name: "Flexiones en silla", primary_muscle: "chest", secondary_muscles: [], equipment: "body_only", measure: "reps" },
    ];
    begin();
    open();
    await user.click((await options()).getByRole("button", { name: "Cambiar por otro" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Cambiar ejercicio" }));
    const rows = within(await sheet.findByRole("list", { name: "Ejercicios" })).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringContaining("Flexiones en silla")]);
    await user.click(within(rows[0]).getByRole("button", { name: /^Flexiones/ }));
    expect(mine().lines.map((l) => l.name)).toEqual(["Flexiones en silla", "Plancha abdominal"]);
    expect(server.calls.some((c) => c.method === "PUT" && c.path.startsWith("/routines"))).toBe(false);
  });

  it("adds an exercise and writes a note", async () => {
    gymServer();
    begin();
    open();
    await user.click(screen.getByRole("button", { name: "Agregar ejercicios" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Agregar ejercicios" }));
    await user.click(await sheet.findByRole("button", { name: /^Curl/ }));
    await user.click(sheet.getByRole("button", { name: "Agregar 1 ejercicio" }));
    expect(mine().lines).toHaveLength(3);
    await user.type((await options()).getByLabelText("Nota"), "Codos quietos");
    expect(mine().lines[0].note).toBe("Codos quietos");
  });
});

describe("the page of an exercise", () => {
  it("is one touch from its preview, and what was noted stays", async () => {
    gymServer();
    begin();
    open();
    fireEvent.change(press().getByLabelText("Repeticiones, serie 1"), { target: { value: "9" } });
    await user.click(await press().findByRole("button", { name: `Ver cómo se hace ${PRESS}` }));
    expect(screen.getByRole("link", { name: "Ver ficha y progreso" })).toHaveAttribute(
      "href", "/personal/gym/ejercicios/Bench",
    );
    cleanup();
    open();
    expect(press().getByLabelText("Repeticiones, serie 1")).toHaveValue("9");
  });
});

describe("finishing", () => {
  it("still shows the records this device kept before they had detail", () => {
    gymServer();
    begin();
    updateEntry("u1", "s1", (entry) => ({
      ...entry, dirty: false, session: { ...entry.session, finishedAt: "2026-12-30T23:47:00Z" },
      records: [{ exercise_key: "Bench", custom_exercise_id: null, name: PRESS, weight_g: 20412, reps: 8, seconds: null }] as never,
    }));
    open();
    expect(within(screen.getByRole("region", { name: "Récords" })).getByText("45 × 8")).toBeInTheDocument();
  });

  it("asks when there are sets left, and sums it up with the records", async () => {
    const server = gymServer();
    begin();
    open();
    await user.click(press().getByRole("button", { name: "Serie 1 hecha" }));
    const { answer } = server.api;
    server.api.answer = async (method, path, body) => {
      const response = await answer(method, path, body);
      if (method !== "PUT") return response;
      const saved = await response.json();
      return Response.json({
        ...saved,
        records: [{
          exercise_key: "Bench", custom_exercise_id: null, name: PRESS, weight_g: 20412, reps: 8, seconds: null,
          bests: [
            { kind: "weight", weight_g: 20412, reps: 8, seconds: null, estimated_1rm_g: null },
            { kind: "one_rep_max", weight_g: 20412, reps: 8, seconds: null, estimated_1rm_g: 25855 },
          ],
        }],
      });
    };
    await user.click(screen.getByRole("button", { name: "Terminar" }));
    expect(screen.getByRole("group", { name: "Te faltan 3 series. ¿Terminar?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sí, terminar" }));

    expect(screen.getByText("0 min")).toBeInTheDocument();
    expect(screen.getByText("1 de 4")).toBeInTheDocument();
    expect(screen.getByText("Los récords se ven cuando se envíe.")).toBeInTheDocument();
    const records = await screen.findByRole("region", { name: "Récords" }, { timeout: 3000 });
    expect(await within(records).findByText("45 lb × 8")).toBeInTheDocument();
    expect(within(records).getByText("1RM estimado")).toBeInTheDocument();
    expect(within(records).getByText("57 lb")).toBeInTheDocument();
    expect(within(records).getByRole("link", { name: PRESS })).toHaveAttribute(
      "href", "/personal/gym/ejercicios/Bench",
    );
    expect(localStorage.getItem("fh:gym:u1:s1")).toBeNull();
    expect(entriesOf("u1")).toHaveLength(1);
  });

  it("opens one of the history, corrects it and deletes it", async () => {
    const server = gymServer();
    server.api.sessions.set("s1", apiSession({
      finished_at: "2026-12-30T23:47:00Z", exercises: [apiLine({ estimated_1rm_g: 25855 })],
    }));
    open();
    expect(await screen.findByText("47 min")).toBeInTheDocument();
    expect(screen.getByText("1RM estimado: 57 lb")).toBeInTheDocument();
    expect(screen.queryByLabelText("Repeticiones, serie 1")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Corregir" }));
    fireEvent.change(press().getByLabelText("Repeticiones, serie 1"), { target: { value: "9" } });
    fireEvent.change(screen.getByLabelText("Duración (min)"), { target: { value: "50" } });
    await user.click(screen.getByRole("button", { name: "Listo" }));
    expect(screen.getByText("45 × 9")).toBeInTheDocument();
    expect(screen.getByText("50 min")).toBeInTheDocument();
    expect(await screen.findByText("Guardado", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(server.api.sessions.get("s1")!.exercises[0].sets[0].reps).toBe(9);
    expect(server.api.sessions.get("s1")!.finished_at).toBe("2026-12-30T23:50:00.000Z");

    await user.click(screen.getByRole("button", { name: "Eliminar entrenamiento" }));
    await user.click(screen.getByRole("button", { name: "Sí, eliminar" }));
    expect(server.api.sessions.size).toBe(0);
    expect(push).toHaveBeenCalledWith("/personal/gym");
  });

  it("says when it does not exist", async () => {
    gymServer();
    open("nope");
    expect(await screen.findByText("Este entrenamiento no existe.")).toBeInTheDocument();
  });
});

describe("when another screen saved first", () => {
  async function collide() {
    const server = gymServer();
    begin();
    open();
    await screen.findByText("Guardado", {}, { timeout: 3000 });
    server.api.saveElsewhere("s1", (s) => ({ ...s, exercises: [apiLine({ sets: [apiSet(), apiSet()] })] }));
    await user.click(press().getByRole("button", { name: "Serie 1 hecha" }));
    const dialog = await screen.findByRole("dialog", { name: "Cambió en otra pantalla" }, { timeout: 3000 });
    return { server, dialog: within(dialog) };
  }

  it("shows both and keeps this one if chosen", async () => {
    const { server, dialog } = await collide();
    expect(await dialog.findByText("2 de 2 series")).toBeInTheDocument();
    expect(dialog.getByText("1 de 4 series")).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Usar el de este dispositivo" }));
    expect(await screen.findByText("Guardado", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(server.api.sessions.get("s1")!.exercises).toHaveLength(2);
  });

  it("takes the other one if chosen", async () => {
    const { dialog } = await collide();
    await user.click(await dialog.findByRole("button", { name: "Usar el de la otra pantalla" }));
    expect(mine().lines[0].sets).toHaveLength(2);
    expect(screen.queryByRole("dialog", { name: "Cambió en otra pantalla" })).toBeNull();
  });

  it("can be put off, and stays unsent", async () => {
    const { server, dialog } = await collide();
    await user.click(dialog.getByRole("button", { name: "Cerrar" }));
    expect(screen.getByText("Pendiente")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Elegir" })).toBeInTheDocument();
    expect(server.api.sessions.get("s1")!.exercises).toHaveLength(1);
  });
});

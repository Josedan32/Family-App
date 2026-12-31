import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, waitForElementToBeRemoved, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", async () => ({
  useRouter: () => ({ push, prefetch: () => undefined }),
  useSearchParams: (await import("@/test/browserSearch")).useBrowserSearch,
}));

import { clearGymStorage, entriesOf, start } from "@/lib/gym/sessionStore";
import { startFree } from "@/lib/gym/session";

import { GymSync } from "../gym/GymSync";
import { RoutinePage } from "../gym/RoutinePage";
import { gymServer } from "@/test/gymServer";
import { planned, routineLine, routineOf } from "@/test/gymSession";
import { user } from "@/test/gymUser";


// One that runs out of time goes on touching the page of the next ones.
vi.setConfig({ testTimeout: 20_000 });

const visit = (search: string) =>
  window.history.pushState(null, "", `/personal/gym/rutinas/r1${search}`);

function open(id = "r1") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <a href="/personal/finanzas">Finanzas</a>
      <RoutinePage id={id} />
    </QueryClientProvider>,
  );
}

async function pick(...names: string[]) {
  await user.click(await screen.findByRole("button", { name: "Agregar ejercicios" }));
  const sheet = await screen.findByRole("dialog", { name: "Agregar ejercicios" });
  // Asking whether each of its many rows is visible is most of what this file takes.
  for (const name of names) {
    await user.click(await within(sheet).findByRole("button", { name: new RegExp(`^${name}`), hidden: true }));
  }
  await user.click(within(sheet).getByRole("button", { name: /^Agregar \d+ ejercicio/ }));
}

const lines = () => within(screen.getByRole("list", { name: "Ejercicios de la rutina" })).getAllByRole("listitem");
const line = (name: RegExp) => lines().find((li) => name.test(li.textContent ?? ""))!;

describe("the routine editor", () => {
  beforeEach(() => {
    push.mockReset();
    visit("?nueva=1&dia=0");
  });

  it("creates a routine with several exercises and opens it again as it was", async () => {
    const server = gymServer();
    const first = open();
    await user.type(await screen.findByLabelText("Nombre"), "Empuje");
    expect(screen.getByLabelText("Día")).toHaveValue("0");
    await pick("Curl", "Press de banca", "Plancha");
    expect(lines().map((li) => li.textContent)).toEqual([
      expect.stringContaining("Curl"), expect.stringContaining("Press"), expect.stringContaining("Plancha"),
    ]);

    await user.click(within(line(/Curl/)).getByRole("button", { name: /^Curl/ }));
    const curl = within(line(/Curl/));
    expect(curl.getByText("El de una sola mancuerna")).toBeInTheDocument();
    for (const set of [2, 1]) {
      await user.click(curl.getByRole("button", { name: `Opciones de la serie ${set}` }));
      await user.click(await screen.findByRole("button", { name: "Quitar serie" }));
    }
    await user.type(curl.getByLabelText("Repeticiones, serie 1"), "8-12");
    await user.type(curl.getByLabelText("Peso (lb), serie 1"), "17,5");
    // The next one starts like it, and changes on its own.
    await user.click(curl.getByRole("button", { name: "Agregar serie" }));
    expect(curl.getByLabelText("Repeticiones, serie 2")).toHaveValue("8-12");
    await user.clear(curl.getByLabelText("Peso (lb), serie 2"));
    await user.type(curl.getByLabelText("Peso (lb), serie 2"), "20");
    await user.click(curl.getByRole("button", { name: "Al fallo, serie 2" }));
    await user.click(curl.getByRole("button", { name: "Opciones de la serie 1" }));
    await user.click(await screen.findByRole("radio", { name: "Calentamiento" }));
    await user.click(screen.getByRole("button", { name: "Cerrar" }));
    await user.type(curl.getByLabelText("Nota"), "Sin balanceo");
    await user.click(within(line(/Plancha/)).getByRole("button", { name: "Subir Plancha abdominal" }));
    await user.click(screen.getByRole("button", { name: "Guardar rutina" }));

    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/personal/gym"));
    expect(server.routines).toHaveLength(1);
    expect(server.routines[0]).toMatchObject({ id: "r1", name: "Empuje", weekday: 0 });
    expect(server.routines[0].exercises[0].planned_sets).toEqual([
      planned({ kind: "warmup", weight_g: 7938 }), planned({ weight_g: 9072, to_failure: true }),
    ]);

    first.unmount();
    visit("");
    open();
    expect(await screen.findByLabelText("Nombre")).toHaveValue("Empuje");
    expect(lines().map((li) => li.textContent)).toEqual([
      expect.stringContaining("2 series · 8–12 reps · 1 al fallo · 17,5–20 lb"), expect.stringContaining("Plancha"),
      expect.stringContaining("Press"),
    ]);
  }, 15_000);

  it.each([
    ["the network fails", "offline" as const, /Revisa tu conexión/],
    ["the day is taken", { status: 409, type: "weekday_taken", title: "Ese día ya tiene una rutina" }, /Ese día ya tiene una rutina/],
  ])("loses nothing when %s", async (_, failure, message) => {
    const server = gymServer();
    open();
    await user.type(await screen.findByLabelText("Nombre"), "Empuje");
    await pick("Curl");
    server.fail = failure;
    await user.click(screen.getByRole("button", { name: "Guardar rutina" }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Nombre")).toHaveValue("Empuje");
    expect(lines()).toHaveLength(1);

    server.fail = null;
    await user.click(screen.getByRole("button", { name: "Guardar rutina" }));
    await vi.waitFor(() => expect(push).toHaveBeenCalled());
    expect(server.routines).toHaveLength(1);
  });

  it("sends nothing while something is wrong, and opens the exercise that has it", async () => {
    const server = gymServer();
    open();
    await pick("Curl");
    await user.click(within(line(/Curl/)).getByRole("button", { name: /^Curl/ }));
    await user.type(within(line(/Curl/)).getByLabelText("Peso (lb), serie 2"), "mucho");
    await user.click(within(line(/Curl/)).getByRole("button", { name: /^Curl/ }));
    await user.click(screen.getByRole("button", { name: "Guardar rutina" }));
    expect(screen.getByText("Escribe un nombre")).toBeInTheDocument();
    expect(screen.getByText("Escribe un peso como 17,5")).toBeInTheDocument();
    expect(server.calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("goes back from the catalog to the routine, with what was typed", async () => {
    gymServer();
    open();
    await user.type(await screen.findByLabelText("Nombre"), "Empuje");
    await user.click(screen.getByRole("button", { name: "Agregar ejercicios" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    window.history.back();
    await waitForElementToBeRemoved(() => screen.queryByRole("dialog"));
    expect(screen.getByLabelText("Nombre")).toHaveValue("Empuje");
    expect(window.location.search).toBe("?nueva=1&dia=0");
  });

  it("shows the drawing of each exercise, and how it is done when touched", async () => {
    gymServer();
    open();
    await pick("Curl", "Press de banca");
    const drawing = (name: RegExp) => within(line(name)).getByRole("button", { name: /^Ver cómo se hace/ });
    expect(drawing(/Press/).querySelector("img")!.src).toMatch(/thumb\/bench\.webp$/);
    expect(drawing(/Curl/).querySelector("img")!.src).toMatch(/muscle\/biceps-brachii\.webp$/);

    await user.click(screen.getByRole("button", { name: "Subir Press de banca con barra" }));
    expect(lines()[0]).toHaveTextContent("Press");
    expect(within(lines()[0]).getAllByRole("button", { name: /^Ver cómo se hace Press/ })).toHaveLength(1);
    await user.click(drawing(/Press/));
    expect(await screen.findByRole("dialog", { name: "Press de banca con barra" })).toHaveTextContent("Empújala.");
    await user.click(screen.getByRole("button", { name: "Cerrar" }));

    await user.click(within(line(/Curl/)).getByRole("button", { name: /^Curl/ }));
    await user.click(screen.getByRole("button", { name: "Quitar" }));
    expect(lines()).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /^Ver cómo se hace/ })).toHaveLength(1);
  });

  it("duplicates and removes an exercise", async () => {
    gymServer();
    open();
    await pick("Curl");
    await user.click(within(lines()[0]).getByRole("button", { name: /^Curl/ }));
    await user.click(screen.getByRole("button", { name: "Duplicar" }));
    expect(lines()).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Quitar" }));
    expect(lines()).toHaveLength(1);
  });

  it("keeps the focus on the exercise that moves", async () => {
    gymServer();
    open();
    await pick("Curl", "Press de banca", "Plancha");
    await user.click(screen.getByRole("button", { name: "Subir Plancha abdominal" }));
    expect(screen.getByRole("button", { name: "Subir Plancha abdominal" })).toHaveFocus();
    await user.click(document.activeElement as HTMLElement);
    // At the top there is only one way to go.
    expect(screen.getByRole("button", { name: "Bajar Plancha abdominal" })).toHaveFocus();
    expect(screen.getByText("Plancha abdominal, puesto 1 de 3")).toBeInTheDocument();
  });

  it("creates an own exercise from the picker and leaves it chosen", async () => {
    const server = gymServer();
    open();
    await user.click(await screen.findByRole("button", { name: "Agregar ejercicios" }));
    const picker = await screen.findByRole("dialog", { name: "Agregar ejercicios" });
    await user.type(await within(picker).findByRole("searchbox"), "remo raro");
    await user.click(within(picker).getByRole("button", { name: "Crear ejercicio" }));
    const form = await screen.findByRole("dialog", { name: "Crear ejercicio" });
    expect(within(form).getByLabelText("Nombre")).toHaveValue("remo raro");
    await user.selectOptions(within(form).getByLabelText("Músculo principal"), "middle_back");
    await user.click(within(form).getByRole("button", { name: "Crear" }));
    await user.click(await within(picker).findByRole("button", { name: "Agregar 1 ejercicio" }));
    expect(lines()[0]).toHaveTextContent("remo raro");
    expect(server.custom).toHaveLength(1);
  });

  it("deletes a routine after asking", async () => {
    const server = gymServer({ routines: [{ id: "r1", name: "Vieja", weekday: null, notes: null, exercises: [] }] });
    visit("");
    open();
    await user.click(await screen.findByRole("button", { name: "Eliminar rutina" }));
    await user.click(screen.getByRole("button", { name: "Sí, eliminar" }));
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/personal/gym"));
    expect(server.routines).toEqual([]);
  });

  it("says when the routine does not exist", async () => {
    visit("");
    gymServer();
    open("nope");
    expect(await screen.findByText("Esta rutina no existe.")).toBeInTheDocument();
  });
});

describe("leaving the routine editor", () => {
  const EDITOR = "/personal/gym/rutinas/r1";
  const saved = { id: "r1", name: "Empuje", weekday: null, notes: null, exercises: [] };
  const menuLink = () => screen.getByRole("link", { name: "Finanzas", hidden: true });
  const question = () => screen.queryByRole("dialog", { name: "Cambios sin guardar" });
  // jsdom cannot follow a link: what matters is whether the page let it through.
  const followed = vi.fn();
  const onClick = (event: MouseEvent) => {
    if (!(event.target as Element).closest("a")) return;
    event.preventDefault();
    followed();
  };

  beforeEach(() => {
    push.mockReset();
    followed.mockClear();
    document.addEventListener("click", onClick);
    window.history.pushState(null, "", "/personal/gym");
    visit("");
    return () => document.removeEventListener("click", onClick);
  });

  it("asks before a link takes the changes away", async () => {
    gymServer({ routines: [saved] });
    open();
    await user.type(await screen.findByLabelText("Nombre"), " A");
    await user.click(menuLink());
    expect(question()).toBeInTheDocument();
    expect(followed).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Seguir editando" }));
    await vi.waitFor(() => expect(question()).toBeNull());
    expect(screen.getByLabelText("Nombre")).toHaveValue("Empuje A");
    expect(push).not.toHaveBeenCalled();

    await user.click(menuLink());
    await user.click(screen.getByRole("button", { name: "Salir sin guardar" }));
    expect(push).toHaveBeenCalledWith("/personal/finanzas");
  });

  it("asks before going back, and goes back only when told to", async () => {
    gymServer({ routines: [saved] });
    open();
    await user.type(await screen.findByLabelText("Nombre"), " A");
    window.history.back();
    expect(await screen.findByRole("dialog", { name: "Cambios sin guardar" })).toBeInTheDocument();
    expect(window.location.pathname).toBe(EDITOR);

    await user.click(screen.getByRole("button", { name: "Seguir editando" }));
    expect(window.location.pathname).toBe(EDITOR);
    expect(screen.getByLabelText("Nombre")).toHaveValue("Empuje A");

    window.history.back();
    await user.click(await screen.findByRole("button", { name: "Salir sin guardar" }));
    await vi.waitFor(() => expect(window.location.pathname).toBe("/personal/gym"));
  });

  it("does not ask when nothing changed, or it was put back as it was", async () => {
    gymServer({ routines: [saved] });
    open();
    const name = await screen.findByLabelText("Nombre");
    await user.click(menuLink());
    expect(followed).toHaveBeenCalledTimes(1);

    await user.type(name, " A");
    await user.clear(name);
    await user.type(name, "Empuje");
    await user.click(menuLink());
    expect(followed).toHaveBeenCalledTimes(2);
    expect(question()).toBeNull();
  });

  it("does not ask once the routine is saved", async () => {
    gymServer({ routines: [saved] });
    open();
    await user.type(await screen.findByLabelText("Nombre"), " A");
    await pick("Curl");
    await user.click(screen.getByRole("button", { name: "Guardar rutina" }));
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/personal/gym"));
    await user.click(menuLink());
    expect(followed).toHaveBeenCalled();
    expect(question()).toBeNull();
  });

  it("does not ask when going back only closes the catalog", async () => {
    gymServer({ routines: [saved] });
    open();
    await user.type(await screen.findByLabelText("Nombre"), " A");
    await user.click(screen.getByRole("button", { name: "Agregar ejercicios" }));
    window.history.back();
    await waitForElementToBeRemoved(() => screen.queryByRole("dialog", { name: "Agregar ejercicios" }));
    expect(question()).toBeNull();
  });
});

describe("starting it from its page", () => {
  const friday = () => ({ ...routineOf(routineLine()), weekday: 4 });
  const show = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <GymSync userId="u1"><RoutinePage id="r1" /></GymSync>
      </QueryClientProvider>,
    );
  };
  const saves = (server: ReturnType<typeof gymServer>) =>
    server.calls.filter((c) => c.method === "PUT" && c.path.startsWith("/routines"));

  beforeEach(() => {
    push.mockReset();
    clearGymStorage();
    visit("");
  });

  it("starts it on any day and leaves it as it was", async () => {
    const server = gymServer({ routines: [friday()] });
    show();
    await user.click(await screen.findByRole("button", { name: "Empezar" }));
    const [{ session }] = entriesOf("u1");
    expect(session).toMatchObject({ name: "Empuje", routineId: "r1" });
    expect(push).toHaveBeenCalledWith(`/personal/gym/sesion/${session.id}`);
    expect(saves(server)).toEqual([]);
  });

  it("asks to save the changes first, and starts with them", async () => {
    const server = gymServer({ routines: [friday()] });
    show();
    await user.type(await screen.findByLabelText("Nombre"), " fuerte");
    await user.click(screen.getByRole("button", { name: "Empezar" }));
    const question = within(screen.getByRole("dialog", { name: "Guarda antes de empezar" }));
    expect(entriesOf("u1")).toEqual([]);
    await user.click(question.getByRole("button", { name: "Guardar y empezar" }));
    await waitFor(() => expect(entriesOf("u1")).toHaveLength(1));
    const [{ session }] = entriesOf("u1");
    expect(session.name).toBe("Empuje fuerte");
    expect(push.mock.calls).toEqual([[`/personal/gym/sesion/${session.id}`]]);
    expect(saves(server)).toHaveLength(1);
  });

  it("does not start when the changes are not saved", async () => {
    const server = gymServer({ routines: [friday()] });
    show();
    await user.type(await screen.findByLabelText("Nombre"), " fuerte");
    server.fail = "offline";
    await user.click(screen.getByRole("button", { name: "Empezar" }));
    await user.click(screen.getByRole("button", { name: "Guardar y empezar" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(entriesOf("u1")).toEqual([]);
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Nombre")).toHaveValue("Empuje fuerte");
  });

  it("offers to go on with the open one instead", async () => {
    gymServer({ routines: [friday()] });
    start("u1", startFree("s9", new Date()));
    show();
    expect(await screen.findByRole("link", { name: "Continuar" })).toHaveAttribute("href", "/personal/gym/sesion/s9");
    expect(screen.queryByRole("button", { name: "Empezar" })).toBeNull();
  });

  it("is not there until a new one is saved", async () => {
    visit("?nueva=1");
    gymServer();
    show();
    await screen.findByLabelText("Nombre");
    expect(screen.queryByRole("button", { name: "Empezar" })).toBeNull();
  });
});

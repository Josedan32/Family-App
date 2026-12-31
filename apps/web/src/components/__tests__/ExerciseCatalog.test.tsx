import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", async () => ({
  useSearchParams: (await import("@/test/browserSearch")).useBrowserSearch,
}));

import { ExerciseCatalog } from "../gym/ExerciseCatalog";
import { CATALOG, gymServer } from "@/test/gymServer";
import { user } from "@/test/gymUser";


function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ExerciseCatalog />
    </QueryClientProvider>,
  );
  return screen.findByRole("list", { name: "Ejercicios" });
}
const rows = () => within(screen.getByRole("list", { name: "Ejercicios" })).getAllByRole("listitem");

beforeEach(() => window.history.replaceState(null, "", "/personal/gym/ejercicios"));

const muscle = (name: string) => document.querySelector(`[data-muscle="${name}"]`)!;

describe("the exercise catalog", () => {
  it("filters by the muscle touched on the body, and by its list just the same", async () => {
    gymServer();
    await open();
    expect(muscle("biceps")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Elegir en el cuerpo" }));
    fireEvent.click(muscle("biceps"));
    expect(rows()).toHaveLength(1);
    expect(screen.getByLabelText("Músculo")).toHaveValue("biceps");
    expect(muscle("biceps")).toHaveAttribute("data-selected", "true");
    expect(window.location.search).toBe("?musculo=biceps");

    await user.selectOptions(screen.getByLabelText("Músculo"), "lats");
    expect(muscle("lats")).toHaveAttribute("data-selected", "true");
    // Touching it again takes it away.
    fireEvent.click(muscle("lats"));
    expect(screen.getByLabelText("Músculo")).toHaveValue("");
    expect(window.location.search).toBe("");
  });

  it("starts from the muscle in the address, and not from an unknown one", async () => {
    gymServer();
    window.history.replaceState(null, "", "/personal/gym/ejercicios?musculo=lats");
    await open();
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toHaveTextContent("Jalón al pecho");
    cleanup();
    window.history.replaceState(null, "", "/personal/gym/ejercicios?musculo=nada");
    await open();
    expect(rows()).toHaveLength(40);
  });

  it("leads from the preview to the page of the exercise", async () => {
    gymServer();
    await open();
    await user.click(screen.getByRole("button", { name: "Ver cómo se hace Press de banca con barra" }));
    expect(screen.getByRole("link", { name: "Ver ficha y progreso" })).toHaveAttribute(
      "href", "/personal/gym/ejercicios/Bench",
    );
  });

  it("draws a part of the list and the rest when asked", async () => {
    gymServer();
    await open();
    expect(rows()).toHaveLength(40);
    expect(screen.getByText(`${CATALOG.length} ejercicios`)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Ver más" }));
    expect(rows()).toHaveLength(CATALOG.length);
    expect(screen.queryByRole("button", { name: "Ver más" })).toBeNull();
  });

  it("searches without accents and filters by muscle, equipment and type", async () => {
    gymServer();
    await open();
    await user.type(screen.getByRole("searchbox"), "jalon");
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toHaveTextContent("Jalón al pecho");
    await user.clear(screen.getByRole("searchbox"));

    await user.selectOptions(screen.getByLabelText("Músculo"), "biceps");
    expect(rows()).toHaveLength(1);
    await user.selectOptions(screen.getByLabelText("Equipo"), "barbell");
    expect(screen.getByText("Ningún ejercicio coincide.")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Músculo"), "");
    expect(rows()[0]).toHaveTextContent("Press de banca con barra");
    await user.selectOptions(screen.getByLabelText("Tipo"), "cardio");
    await user.click(screen.getByRole("button", { name: "Limpiar" }));
    expect(rows()).toHaveLength(40);
  });

  it("creates, edits and deletes an own exercise", async () => {
    const server = gymServer();
    await open();
    await user.click(screen.getByRole("button", { name: "Crear ejercicio" }));
    let form = await screen.findByRole("dialog", { name: "Crear ejercicio" });
    await user.click(within(form).getByRole("button", { name: "Crear" }));
    expect(within(form).getByText("Escribe un nombre")).toBeInTheDocument();
    expect(within(form).getByText("Elige un músculo")).toBeInTheDocument();
    await user.type(within(form).getByLabelText("Nombre"), "Remo raro");
    await user.selectOptions(within(form).getByLabelText("Músculo principal"), "lats");
    server.fail = "offline";
    await user.click(within(form).getByRole("button", { name: "Crear" }));
    expect(await within(form).findByText(/Revisa tu conexión/)).toBeInTheDocument();
    expect(within(form).getByLabelText("Nombre")).toHaveValue("Remo raro");
    server.fail = null;
    await user.click(within(form).getByRole("button", { name: "Crear" }));

    await user.click(await screen.findByRole("button", { name: /^Remo raro/ }));
    form = await screen.findByRole("dialog", { name: "Editar ejercicio" });
    await user.type(within(form).getByLabelText("Nombre"), " 2");
    await user.click(within(form).getByRole("button", { name: "Guardar" }));
    await user.click(await screen.findByRole("button", { name: /^Remo raro 2/ }));
    form = await screen.findByRole("dialog", { name: "Editar ejercicio" });
    await user.click(within(form).getByRole("button", { name: "Eliminar ejercicio" }));
    await user.click(within(form).getByRole("button", { name: "Sí, eliminar" }));
    await vi.waitFor(() => expect(screen.queryByText("Remo raro 2")).toBeNull());
    expect(server.custom).toEqual([]);
  });
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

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

describe("the exercise catalog", () => {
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

    await user.click(screen.getByRole("button", { name: "Filtros" }));
    await user.selectOptions(screen.getByLabelText("Músculo"), "biceps");
    expect(rows()).toHaveLength(1);
    await user.selectOptions(screen.getByLabelText("Equipo"), "barbell");
    expect(screen.getByText("Ningún ejercicio coincide.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Quitar filtro Bíceps" }));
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

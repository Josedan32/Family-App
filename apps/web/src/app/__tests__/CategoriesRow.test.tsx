import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CategoriesRow } from "../(app)/ajustes/perfil/CategoriesRow";

const category = (id: string, name: string, is_system = false, kind = "expense") => ({
  id, name, kind, is_system,
});

/** Answers like the API, and remembers what was written. */
function api(role: string, failure?: { status: number; type: string; title: string }) {
  let stored = [
    category("c1", "Comida", true),
    category("c2", "Mascotas"),
    category("c3", "Salario", true, "income"),
  ];
  const writes: [string, string, unknown][] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace("/api/proxy", "");
    const method = init?.method ?? "GET";
    if (method === "GET") {
      if (path === "/households/current") return Response.json({ my_role: role });
      return Response.json(stored.filter((c) => path === `/categories?kind=${c.kind}`));
    }
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    writes.push([method, path, body]);
    if (failure) return Response.json(failure, { status: failure.status });
    if (method === "POST") stored.push(category("c9", body.name, false, body.kind));
    if (method === "PATCH") stored = stored.map((c) => (c.id === "c2" ? { ...c, ...body } : c));
    if (method === "DELETE") stored = stored.filter((c) => c.id !== "c2");
    return Response.json({});
  }));
  return writes;
}

async function open() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CategoriesRow />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Categorías/ }));
  await screen.findByText("Comida");
}

const edit = () => fireEvent.click(screen.getByRole("button", { name: "Editar Mascotas" }));

afterEach(() => vi.unstubAllGlobals());

describe("the categories of the household", () => {
  it("shows expenses first and income one tap away", async () => {
    api("admin");
    await open();
    expect(screen.queryByText("Salario")).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "Ingresos" }));

    expect(await screen.findByText("Salario")).toBeInTheDocument();
    expect(screen.queryByText("Comida")).toBeNull();
  });

  it("creates one of the kind in view", async () => {
    const writes = api("adult");
    await open();
    fireEvent.click(screen.getByRole("radio", { name: "Ingresos" }));
    fireEvent.change(await screen.findByLabelText("Nueva categoría de ingresos"), {
      target: { value: " Arriendo " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Crear" }));

    expect(await screen.findByText("Arriendo")).toBeInTheDocument();
    expect(writes).toEqual([["POST", "/categories", { kind: "income", name: "Arriendo" }]]);
    expect(screen.getByLabelText("Nueva categoría de ingresos")).toHaveValue("");
  });

  it("asks for a name instead of sending an empty one", async () => {
    const writes = api("admin");
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Crear" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Escribe un nombre");
    expect(writes).toEqual([]);
  });

  it("explains a repeated name beside the field", async () => {
    api("admin", {
      status: 409, type: "duplicate_category", title: "Ya existe una categoría con ese nombre",
    });
    await open();
    const field = screen.getByLabelText("Nueva categoría de gastos");
    expect(field).toHaveAttribute("maxlength", "60");
    fireEvent.change(field, { target: { value: "Comida" } });
    fireEvent.click(screen.getByRole("button", { name: "Crear" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Ya existe una categoría con ese nombre",
    );
    expect(field).toHaveValue("Comida");
  });

  it("renames one of the household and gives the focus back", async () => {
    const writes = api("admin");
    await open();
    edit();
    const field = screen.getByLabelText("Nombre de la categoría");
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: "Perro" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    const button = await screen.findByRole("button", { name: "Editar Perro" });
    expect(writes).toEqual([["PATCH", "/categories/c2", { name: "Perro" }]]);
    await waitFor(() => expect(button).toHaveFocus());
  });

  it("archives only after saying what happens to the movements", async () => {
    const writes = api("admin");
    await open();
    edit();
    fireEvent.click(screen.getByRole("button", { name: "Archivar" }));
    expect(
      screen.getByText("¿Archivar Mascotas? Los movimientos anteriores la conservan."),
    ).toBeInTheDocument();
    expect(writes).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Sí, archivar" }));

    await waitFor(() => expect(screen.queryByText("Mascotas")).toBeNull());
    expect(writes).toEqual([["DELETE", "/categories/c2", undefined]]);
    // Nothing of that row is left to hold it.
    expect(within(screen.getByRole("dialog")).getByText("Del hogar")).toHaveFocus();
  });

  it("offers no change on the ones of the app", async () => {
    api("admin");
    await open();

    expect(screen.getAllByRole("button", { name: /^Editar/ })).toHaveLength(1);
  });

  it.each(["adult", "teen"])("lets the role %s create, and nothing more", async (role) => {
    api(role);
    await open();

    expect(await screen.findByRole("button", { name: "Crear" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Editar/ })).toBeNull();
  });

  it("is read-only for a guest", async () => {
    api("guest");
    await open();
    await screen.findByText("Mascotas");

    expect(screen.queryByRole("button", { name: "Crear" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Editar/ })).toBeNull();
  });
});

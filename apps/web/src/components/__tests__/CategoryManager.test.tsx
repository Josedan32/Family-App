import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CategoryIconsProvider } from "../finance/CategoryIconsProvider";
import { CategoryManager } from "../finance/CategoryManager";
import { CategoryIcon } from "../ui/CategoryIcon";

const category = (id: string, name: string, over: object = {}) => ({
  id, name, kind: "expense", icon: null, is_system: false, is_reserved: false,
  is_contribution_category: false, archived_at: null, ...over,
});

let sent: [string, string, unknown][];
let categories: ReturnType<typeof category>[];
let role: string;
let failure: { status: number; type: string; title: string } | null;

beforeEach(() => {
  sent = [];
  role = "admin";
  failure = null;
  categories = [
    category("c1", "Comida", { is_system: true }),
    category("c2", "Mascota"),
    category("c3", "Aporte al hogar", { is_reserved: true }),
    category("c4", "Salario", { is_system: true, kind: "income" }),
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url).replace("/api/proxy", "");
      if (!init?.method) {
        return Response.json(path === "/households/current" ? { my_role: role } : categories);
      }
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      sent.push([init.method, path, body]);
      if (failure) return Response.json(failure, { status: failure.status });
      if (init.method === "PATCH") {
        categories = categories.map((c) => (path.endsWith(c.id) ? { ...c, ...body } : c));
      }
      if (init.method === "DELETE") categories = categories.filter((c) => !path.endsWith(c.id));
      return Response.json({});
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const show = (children: React.ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {children}
    </QueryClientProvider>,
  );

describe("CategoryManager", () => {
  it("never offers what only the API writes into", async () => {
    show(<CategoryManager />);
    expect(await screen.findByText("Comida")).toBeInTheDocument();
    expect(screen.queryByText("Aporte al hogar")).toBeNull();
  });

  it("creates a category with the icon chosen", async () => {
    show(<CategoryManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Nueva categoría" }));
    fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: " Plantas " } });
    fireEvent.click(screen.getByRole("radio", { name: "Mascotas" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar categoría" }));
    await waitFor(() =>
      expect(sent).toEqual([
        ["POST", "/categories", { kind: "expense", name: "Plantas", icon: "paw-print" }],
      ]),
    );
  });

  it("changes only the icon of a seeded category", async () => {
    show(<CategoryManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Editar Comida" }));
    expect(screen.getByLabelText("Nombre")).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Café" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar categoría" }));
    await waitFor(() =>
      expect(sent).toEqual([["PATCH", "/categories/c1", { icon: "coffee" }]]),
    );
  });
});

describe("changing what exists", () => {
  const openMascota = async () =>
    fireEvent.click(await screen.findByRole("button", { name: "Editar Mascota" }));

  it("shows expenses first and income one tap away", async () => {
    show(<CategoryManager />);
    await screen.findByText("Comida");
    expect(screen.queryByText("Salario")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Ingresos" }));
    expect(screen.getByText("Salario")).toBeInTheDocument();
    expect(screen.queryByText("Comida")).toBeNull();
  });

  it("renames one of the household and gives the focus back", async () => {
    show(<CategoryManager />);
    await openMascota();
    fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Perro" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar categoría" }));
    const row = await screen.findByRole("button", { name: "Editar Perro" });
    expect(sent).toEqual([["PATCH", "/categories/c2", { name: "Perro", icon: null }]]);
    await waitFor(() => expect(row).toHaveFocus());
  });

  it("archives only after saying what happens to the movements", async () => {
    show(<CategoryManager />);
    await openMascota();
    fireEvent.click(screen.getByRole("button", { name: "Archivar" }));
    expect(
      screen.getByText("¿Archivar Mascota? Los movimientos anteriores la conservan."),
    ).toBeInTheDocument();
    expect(sent).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Sí, archivar" }));
    await screen.findByText("Comida");
    expect(screen.queryByText("Mascota")).toBeNull();
    expect(sent).toEqual([["DELETE", "/categories/c2", undefined]]);
  });

  it("never offers to archive one of the app", async () => {
    show(<CategoryManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Editar Comida" }));
    expect(screen.queryByRole("button", { name: "Archivar" })).toBeNull();
  });

  it("asks for a name instead of sending an empty one", async () => {
    show(<CategoryManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Nueva categoría" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar categoría" }));
    expect(screen.getByText("Escribe un nombre")).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it("explains a repeated name and keeps what was typed", async () => {
    failure = {
      status: 409, type: "duplicate_category", title: "Ya existe una categoría con ese nombre",
    };
    show(<CategoryManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Nueva categoría" }));
    fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Comida" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar categoría" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Ya existe una categoría con ese nombre",
    );
    expect(screen.getByLabelText("Nombre")).toHaveValue("Comida");
  });

  it.each(["adult", "teen"])("lets the role %s create, and nothing more", async (who) => {
    role = who;
    show(<CategoryManager />);
    expect(await screen.findByRole("button", { name: "Nueva categoría" })).toBeInTheDocument();
    expect(screen.getByText(/Solo un administrador puede cambiarlas/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Editar/ })).toBeNull();
  });

  it("is read-only for a guest", async () => {
    role = "guest";
    show(<CategoryManager />);
    await screen.findByText(/Solo un administrador puede cambiarlas/);
    expect(await screen.findByText("Mascota")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nueva categoría" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Editar/ })).toBeNull();
  });
});

describe("a chosen icon", () => {
  const drawing = (element: Element) => element.querySelector("path")!.getAttribute("d");

  it("wins over the one that suits the name", async () => {
    categories = [category("c1", "Comida", { icon: "coffee" })];
    const plain = drawing(show(<CategoryIcon name="Comida" />).container);
    const { container } = show(
      <CategoryIconsProvider>
        <CategoryIcon name="Comida" />
      </CategoryIconsProvider>,
    );
    await waitFor(() => expect(drawing(container)).not.toBe(plain));
  });
});

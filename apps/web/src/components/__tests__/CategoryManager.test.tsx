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
let categories: unknown[];

beforeEach(() => {
  sent = [];
  categories = [
    category("c1", "Comida", { is_system: true }),
    category("c2", "Mascota"),
    category("c3", "Aporte al hogar", { is_reserved: true }),
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method) sent.push([init.method, String(url), JSON.parse(String(init.body))]);
      return { ok: true, status: 200, json: async () => (init?.method ? {} : categories) };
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
        ["POST", "/api/proxy/categories", { kind: "expense", name: "Plantas", icon: "paw-print" }],
      ]),
    );
  });

  it("changes only the icon of a seeded category", async () => {
    show(<CategoryManager />);
    fireEvent.click(await screen.findByRole("button", { name: /Comida/ }));
    expect(screen.getByLabelText("Nombre")).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Café" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar categoría" }));
    await waitFor(() =>
      expect(sent).toEqual([["PATCH", "/api/proxy/categories/c1", { icon: "coffee" }]]),
    );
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

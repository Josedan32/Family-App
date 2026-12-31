import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { CategoriesRow } from "../(app)/ajustes/perfil/CategoriesRow";

afterEach(() => vi.unstubAllGlobals());

it("opens the one place where categories are managed", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      Response.json(
        url.endsWith("/households/current")
          ? { my_role: "admin" }
          : [{ id: "c1", name: "Comida", kind: "expense", icon: null, is_system: true }],
      ),
    ),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CategoriesRow />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Categorías/ }));

  const dialog = screen.getByRole("dialog", { name: "Categorías" });
  expect(await within(dialog).findByRole("button", { name: "Editar Comida" })).toBeInTheDocument();
});

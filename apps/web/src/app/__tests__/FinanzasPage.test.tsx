import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));

import MovementsPage from "../(personal)/finanzas/movimientos/page";
import NewTransactionPage from "../(personal)/finanzas/nuevo/page";
import FinanzasPage from "../(personal)/finanzas/page";

/** What Next hands to a page for that query string. */
const query = (search: string) => ({
  searchParams: Promise.resolve(
    Object.fromEntries(
      [...new Set(new URLSearchParams(search).keys())].map((key) => {
        const values = new URLSearchParams(search).getAll(key);
        return [key, values.length > 1 ? values : values[0]];
      }),
    ),
  ),
});

async function show(search: string) {
  const page = await FinanzasPage(query(search));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {page}
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => Response.json([]))));
afterEach(() => vi.unstubAllGlobals());

describe("FinanzasPage", () => {
  it.each([
    ["savings", "Ahorros", "Crear una meta"],
    ["debts", "Deudas", "Registrar una deuda"],
  ])("is a page of its own for %s, with nothing that depends on the month", async (tab, title, create) => {
    await show(`tab=${tab}&mes=2026-08`);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(title);
    expect((await screen.findAllByRole("button", { name: create })).length).toBeGreaterThan(0);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("button", { name: "Mes anterior" })).toBeNull();
  });

  it("offers the loans next to the cards, only among debts", async () => {
    await show("tab=debts");
    expect(await screen.findByRole("link", { name: /Tarjetas de crédito/ })).toHaveAttribute(
      "href", "/finanzas/tarjetas",
    );
    expect(screen.getByRole("link", { name: /Préstamos/ })).toHaveAttribute(
      "href", "/finanzas/prestamos",
    );
  });

  it("does not offer the loans among savings", async () => {
    await show("tab=savings");
    expect(screen.queryByRole("link", { name: /Préstamos/ })).toBeNull();
  });
});

describe("the retired screens", () => {
  it.each([
    ["/finanzas", FinanzasPage, ["", "tab=income", "tab=expense", "tab=otra", "tab=savings&tab=debts"]],
    ["/finanzas/nuevo", NewTransactionPage, ["", "kind=income"]],
    ["/finanzas/movimientos", MovementsPage, [""]],
  ])("%s leads to the personal finances", async (_, page, searches) => {
    for (const search of searches) {
      await expect(page(query(search)), search).rejects.toThrow(/^redirect \/personal\/finanzas$/);
      await expect(page(query(`${search}&mes=2026-08`)), search).rejects.toThrow(
        /^redirect \/personal\/finanzas\?mes=2026-08$/,
      );
    }
    for (const mes of ["mes=2026-13", "mes=ayer", "mes=", "mes=2026-08&mes=2026-09"]) {
      await expect(page(query(mes)), mes).rejects.toThrow(/^redirect \/personal\/finanzas$/);
    }
  });
});

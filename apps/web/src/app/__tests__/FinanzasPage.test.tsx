import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));

import FinanzasPage from "../(personal)/finanzas/page";

let requests: string[];

function show(query: string) {
  search = query;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FinanzasPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  requests = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      requests.push(String(url));
      return Response.json(String(url).includes("transactions") ? { items: [], next_cursor: null } : []);
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("FinanzasPage", () => {
  it.each([
    ["savings", "Ahorros", "Crear una meta"],
    ["debts", "Deudas", "Registrar una deuda"],
  ])("is a page of its own for %s, with nothing that depends on the month", async (tab, title, create) => {
    show(`tab=${tab}`);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(title);
    expect((await screen.findAllByRole("button", { name: create })).length).toBeGreaterThan(0);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("button", { name: "Mes anterior" })).toBeNull();
    expect(requests.some((url) => url.includes("monthly-summary"))).toBe(false);
  });

  it.each(["tab=income", "tab=expense", ""])("keeps the month and two tabs for %j", (query) => {
    show(query);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Finanzas");
    expect(screen.getByRole("button", { name: "Mes anterior" })).toBeInTheDocument();
    expect(within(screen.getByRole("tablist")).getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Ingresos",
      "Gastos",
    ]);
    expect(requests.some((url) => url.includes("monthly-summary"))).toBe(true);
  });

  it("offers the loans next to the cards, only among debts", async () => {
    show("tab=debts");
    expect(await screen.findByRole("link", { name: /Tarjetas de crédito/ })).toHaveAttribute(
      "href", "/finanzas/tarjetas",
    );
    expect(screen.getByRole("link", { name: /Préstamos/ })).toHaveAttribute(
      "href", "/finanzas/prestamos",
    );
  });

  it.each(["tab=savings", "tab=income", "tab=expense"])("does not offer the loans on %s", (query) => {
    show(query);
    expect(screen.queryByRole("link", { name: /Préstamos/ })).toBeNull();
  });
});

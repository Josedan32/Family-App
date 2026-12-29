import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import type { Transaction } from "../finance/TransactionRow";
import { MovementsPanel } from "../personalFinance/MovementsPanel";

const movement = (over: Partial<Transaction>): Transaction => ({
  id: "t1", kind: "expense", categories: [{ id: "c1", name: "Comida" }], amount_minor: 1000,
  currency: "COP", occurred_on: "2026-09-04", name: "Mercado", note: null, source: "manual",
  is_recurring: false, frequency: null, payment_method: "cash", ...over,
});
const MIXED = [
  movement({}),
  movement({ id: "t2", name: "Bus", categories: [{ id: "c2", name: "Transporte" }] }),
  movement({
    id: "t3", kind: "income", name: "Nómina", categories: [{ id: "i1", name: "Salario" }],
  }),
];

let items: Transaction[];
let broken: boolean;
let requests: string[];

function show(props: Partial<React.ComponentProps<typeof MovementsPanel>> = {}) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MovementsPanel month="2026-09" {...props} />
    </QueryClientProvider>,
  );
}
const titles = () =>
  within(screen.getByRole("list", { name: "Movimientos" }))
    .getAllByRole("button")
    .map((b) => b.textContent);
const open = async (name: RegExp) => {
  fireEvent.click(await screen.findByRole("button", { name }));
  return screen.findByRole("dialog");
};

beforeEach(() => {
  push.mockClear();
  items = MIXED;
  broken = false;
  requests = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url).replace("/api/proxy", "");
      requests.push(`${init?.method ?? "GET"} ${path}`);
      const reply = (status: number, body: unknown) => ({
        ok: status < 400, status, json: async () => body,
      });
      if (broken) return reply(500, null);
      if (init?.method === "DELETE") {
        items = items.filter((m) => !path.endsWith(m.id));
        return reply(204, null);
      }
      if (path.startsWith("/categories")) return reply(200, []);
      if (path.includes("?period=")) return reply(200, { items, next_cursor: null });
      const found = items.find((m) => path.endsWith(m.id));
      return found ? reply(200, found) : reply(404, null);
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("MovementsPanel", () => {
  it("asks for the whole month", async () => {
    show();
    await screen.findByText("Mercado");
    expect(requests).toEqual(["GET /me/transactions?period=2026-09&limit=200"]);
  });

  it("filters by kind and by category", async () => {
    show();
    await screen.findByText("Mercado");
    expect(titles()).toHaveLength(3);

    fireEvent.click(screen.getByRole("radio", { name: "Ingresos" }));
    expect(titles()).toEqual([expect.stringContaining("Nómina")]);

    fireEvent.click(screen.getByRole("radio", { name: "Gastos" }));
    expect(titles()).toHaveLength(2);

    fireEvent.change(screen.getByLabelText("Filtrar por categoría"), { target: { value: "c2" } });
    expect(titles()).toEqual([expect.stringContaining("Bus")]);

    // Transporte has no income: the filter must not leave an empty list behind.
    fireEvent.click(screen.getByRole("radio", { name: "Ingresos" }));
    expect(titles()).toEqual([expect.stringContaining("Nómina")]);
  });

  it("opens a movement in a dialog", async () => {
    show();
    const dialog = await open(/Mercado/);
    expect(await within(dialog).findByText("4 sep 2026")).toBeInTheDocument();
  });

  it("edits in the same dialog", async () => {
    show();
    const dialog = await open(/Mercado/);
    fireEvent.click(await within(dialog).findByRole("button", { name: "Editar" }));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(within(dialog).getByLabelText("Monto")).toHaveValue("1.000");
  });

  it("closes after deleting, without leaving the page or asking for what is gone", async () => {
    show();
    const dialog = await open(/Mercado/);
    fireEvent.click(await within(dialog).findByRole("button", { name: "Eliminar" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Sí, eliminar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(titles()).toHaveLength(2));
    expect(push).not.toHaveBeenCalled();
    const after = requests.slice(requests.indexOf("DELETE /me/transactions/t1") + 1);
    expect(after).not.toContain("GET /me/transactions/t1");
  });

  it("does not offer to change a derived movement", async () => {
    items = [movement({ source: "contribution" })];
    show();
    const dialog = await open(/Mercado/);
    await within(dialog).findByText("4 sep 2026");
    expect(within(dialog).queryByRole("button", { name: "Editar" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Eliminar" })).toBeNull();
  });

  it("links to the full list when the month may not fit", async () => {
    items = Array.from({ length: 200 }, (_, i) => movement({ id: `t${i}`, name: `M${i}` }));
    show();
    expect(await screen.findByRole("link", { name: /Ver todos/ })).toHaveAttribute(
      "href", "/finanzas?tab=expense&mes=2026-09",
    );
  });

  it("does not link anywhere when everything is here", async () => {
    show();
    await screen.findByText("Mercado");
    expect(screen.queryByRole("link", { name: /Ver todos/ })).toBeNull();
  });

  it("invites to record the first movement of an empty month", async () => {
    items = [];
    const onAdd = vi.fn();
    show({ onAdd });
    fireEvent.click(await screen.findByRole("button", { name: "Registrar el primero" }));
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it("offers a retry when it cannot load", async () => {
    broken = true;
    show();
    const retry = await screen.findByRole("button", { name: "Reintentar" });
    broken = false;
    fireEvent.click(retry);
    expect(await screen.findByText("Mercado")).toBeInTheDocument();
  });
});

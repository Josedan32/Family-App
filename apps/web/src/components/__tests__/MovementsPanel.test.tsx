import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", async () => ({
  useRouter: () => ({ push }),
  useSearchParams: (await import("@/test/browserSearch")).useBrowserSearch,
}));

import { VIEW_MODE_STORAGE_KEY } from "@/lib/viewMode";

import type { Transaction } from "../finance/transaction";
import { MovementsPanel, RecentMovements } from "../personalFinance/MovementsPanel";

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
let laterPagesBroken: boolean;
/** After a delete, nothing that is asked for again ever arrives. */
let stuckAfterDelete: boolean;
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
const search = (value: string) =>
  fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
const choose = (...names: string[]) => {
  fireEvent.click(screen.getByRole("button", { name: /^Filtros/ }));
  const sheet = screen.getByRole("dialog", { name: "Filtros" });
  for (const name of names) fireEvent.click(within(sheet).getByRole("button", { name }));
  fireEvent.click(within(sheet).getByRole("button", { name: /^Ver \d+ resultados?$/ }));
};
/** As with the keyboard: the focus is on the row when it opens. */
const deleteFrom = async (list: HTMLElement, name: RegExp) => {
  const row = await within(list).findByRole("button", { name });
  row.focus();
  fireEvent.click(row);
  const dialog = within(screen.getByRole("dialog", { name: "Movimiento" }));
  fireEvent.click(await dialog.findByRole("button", { name: "Eliminar" }));
  fireEvent.click(dialog.getByRole("button", { name: "Sí, eliminar" }));
};
const open = async (name: RegExp) => {
  fireEvent.click(await screen.findByRole("button", { name }));
  return screen.findByRole("dialog");
};

beforeEach(() => {
  push.mockClear();
  items = MIXED;
  broken = false;
  laterPagesBroken = false;
  stuckAfterDelete = false;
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
      if (stuckAfterDelete && requests.some((r) => r.startsWith("DELETE")) && !init?.method) {
        return new Promise(() => undefined);
      }
      if (init?.method === "DELETE") {
        items = items.filter((m) => !path.endsWith(m.id));
        return reply(204, null);
      }
      if (path.startsWith("/categories")) return reply(200, []);
      if (path.includes("?period=")) {
        const from = Number(new URLSearchParams(path.split("?")[1]).get("cursor") ?? 0);
        if (from && laterPagesBroken) return reply(500, null);
        const next = from + 200;
        return reply(200, {
          items: items.slice(from, next),
          next_cursor: next < items.length ? String(next) : null,
        });
      }
      const found = items.find((m) => path.endsWith(m.id));
      return found ? reply(200, found) : reply(404, null);
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("MovementsPanel", () => {
  it.each(["cards", "table"])("says which ones come from a rule, as %s", async (view) => {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, view);
    items = [
      movement({ is_recurring: true, frequency: "monthly", recurring_on: "2026-09-04" }),
      // Marked by hand before the rules existed: nothing creates it.
      movement({ id: "t2", name: "Bus", is_recurring: true, frequency: "monthly" }),
    ];
    show();
    const row = (name: string) =>
      screen.getByText(name).closest(view === "table" ? "tr" : "button");
    await screen.findByText("Mercado");
    expect(row("Mercado")).toHaveTextContent("Recurrente");
    expect(row("Bus")).not.toHaveTextContent("Recurrente");
  });

  it("opens the recurring ones without changing the address", async () => {
    show();
    await screen.findByText("Mercado");
    const before = window.location.href;

    fireEvent.click(screen.getByRole("button", { name: "Recurrentes" }));

    expect(await screen.findByRole("dialog", { name: "Recurrentes" })).toBeInTheDocument();
    expect(window.location.href).toBe(before);
  });

  it("asks for the whole month", async () => {
    show();
    await screen.findByText("Mercado");
    expect(requests).toEqual(["GET /me/transactions?period=2026-09&limit=200"]);
  });

  it("filters by kind", async () => {
    show();
    await screen.findByText("Mercado");
    expect(titles()).toHaveLength(3);

    fireEvent.click(screen.getByRole("radio", { name: "Ingresos" }));
    expect(titles()).toEqual([expect.stringContaining("Nómina")]);

    fireEvent.click(screen.getByRole("radio", { name: "Gastos" }));
    expect(titles()).toHaveLength(2);

  });

  it("finds by name, note or category, whatever the accents", async () => {
    items = [
      movement({ id: "a", name: "Café" }),
      movement({ id: "b", name: "Bus", note: "Ida al médico" }),
      movement({ id: "c", name: "Uno", categories: [{ id: "c9", name: "Educación" }] }),
    ];
    show();
    await screen.findByText("Café");

    for (const [text, found] of [["cafe", "Café"], ["MEDICO", "Bus"], ["educacion", "Uno"]]) {
      search(text);
      expect(titles()).toEqual([expect.stringContaining(found)]);
      expect(screen.getByText("1 de 3 movimientos")).toBeInTheDocument();
    }
  });

  it("combines several methods with a category", async () => {
    items = [
      movement({ id: "a", name: "A", payment_method: "cash" }),
      movement({ id: "b", name: "B", payment_method: "nequi" }),
      movement({ id: "c", name: "C", payment_method: "bancolombia" }),
      movement({
        id: "d", name: "D", payment_method: "nequi", categories: [{ id: "c2", name: "Bus" }],
      }),
    ];
    show();
    await screen.findByText("A");

    choose("Comida", "Efectivo", "Nequi");

    expect(titles()).toEqual([expect.stringContaining("A"), expect.stringContaining("B")]);
    expect(screen.getByText("2 de 4 movimientos")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Quitar filtro Comida" }));
    expect(titles()).toHaveLength(3);
  });

  it("offers only what the month and the kind have", async () => {
    show();
    await screen.findByText("Mercado");
    fireEvent.click(screen.getByRole("radio", { name: "Ingresos" }));
    fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
    const sheet = within(screen.getByRole("dialog", { name: "Filtros" }));
    expect(sheet.getByRole("button", { name: "Salario" })).toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: "Comida" })).toBeNull();
    expect(sheet.queryByRole("button", { name: "Nequi" })).toBeNull();
  });

  it("ignores a filter that the kind on screen does not have", async () => {
    items = [...MIXED, movement({ id: "t4", name: "Taxi", payment_method: "nequi" })];
    show();
    await screen.findByText("Mercado");
    choose("Transporte", "Nequi");
    expect(screen.getByText("Nada con estos filtros.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Ingresos" }));

    expect(titles()).toEqual([expect.stringContaining("Nómina")]);
    expect(screen.queryByRole("button", { name: /Quitar filtro/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Filtros" })).toBeInTheDocument();
  });

  it("clears the filters when nothing matches", async () => {
    show();
    await screen.findByText("Mercado");
    search("zzz");
    expect(screen.getByText("0 de 3 movimientos")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    expect(titles()).toHaveLength(3);
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("does not blame the filters when the kind has nothing", async () => {
    items = [movement({})];
    show();
    await screen.findByText("Mercado");
    fireEvent.click(screen.getByRole("radio", { name: "Ingresos" }));
    expect(screen.getByText("No hay ingresos este mes.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Limpiar filtros" })).toBeNull();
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

  it("closes at once after deleting and leaves the focus on the panel", async () => {
    stuckAfterDelete = true;
    show();
    const panel = await screen.findByRole("region", { name: "Movimientos" });
    await deleteFrom(panel, /Mercado/);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(titles()).toHaveLength(2);
    expect(panel).toHaveFocus();
  });

  it("does not offer to change a derived movement", async () => {
    items = [movement({ source: "contribution" })];
    show();
    const dialog = await open(/Mercado/);
    await within(dialog).findByText("4 sep 2026");
    expect(within(dialog).queryByRole("button", { name: "Editar" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Eliminar" })).toBeNull();
  });

  it("brings a month of several pages whole", async () => {
    items = Array.from({ length: 450 }, (_, i) => movement({ id: `t${i}`, name: `M${i}.` }));
    show();
    await screen.findByText("M0.");
    expect(requests).toEqual([
      "GET /me/transactions?period=2026-09&limit=200",
      "GET /me/transactions?period=2026-09&limit=200&cursor=200",
      "GET /me/transactions?period=2026-09&limit=200&cursor=400",
    ]);
    expect(screen.getByRole("list", { name: "Movimientos" }).children).toHaveLength(450);

    search("M449.");
    expect(titles()).toEqual([expect.stringContaining("M449.")]);
    expect(screen.queryByRole("link", { name: /Ver todos/ })).toBeNull();
  });

  it("shows an error, never part of the month, when a page fails", async () => {
    items = Array.from({ length: 201 }, (_, i) => movement({ id: `t${i}`, name: `M${i}.` }));
    laterPagesBroken = true;
    show();
    const retry = await screen.findByRole("button", { name: "Reintentar" });
    expect(screen.queryByText("M0.")).toBeNull();

    laterPagesBroken = false;
    fireEvent.click(retry);
    await screen.findByText("M0.");
    expect(titles()).toHaveLength(201);
  });

  it("opens the same dialog from a row in table mode", async () => {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, "table");
    show();
    const table = await screen.findByRole("table", { name: "Movimientos" });
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(within(table).queryByRole("link")).toBeNull();

    const dialog = await open(/Mercado/);
    expect(await within(dialog).findByText("4 sep 2026")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Editar" })).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("does not open an unsaved movement in table mode", async () => {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, "table");
    items = [movement({ id: "unsaved-1", name: "Recién" })];
    show();
    fireEvent.click(await screen.findByText("Recién"));
    expect(screen.queryByRole("button", { name: "Recién" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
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

describe("RecentMovements", () => {
  const today = new Date(2026, 11, 27, 12);
  const start = window.history.length;

  function showRecent(address = "/personal/finanzas?mes=2026-12") {
    window.history.pushState(null, "", address);
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <RecentMovements month="2026-12" />
      </QueryClientProvider>,
    );
  }
  const sheet = () => screen.findByRole("dialog", { name: "Movimientos" });
  const openAll = async () => {
    fireEvent.click(await screen.findByRole("button", { name: /^Ver los \d+ movimientos$/ }));
    return sheet();
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: today });
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduced-motion"),
      addEventListener: () => undefined, removeEventListener: () => undefined,
    }));
    items = [
      movement({ id: "a", name: "Tinto", occurred_on: "2026-12-27" }),
      movement({ id: "b", name: "Bolos", occurred_on: "2026-12-27", payment_method: "nequi" }),
      movement({ id: "c", name: "Taxi", occurred_on: "2026-12-26" }),
      movement({ id: "d", name: "Libro", occurred_on: "2026-12-19" }),
      movement({ id: "e", name: "Cine", occurred_on: "2026-12-06" }),
      movement({ id: "f", name: "Nómina", kind: "income", occurred_on: "2026-12-01" }),
    ];
  });
  afterEach(() => vi.useRealTimers());

  it("shows only the five latest", async () => {
    showRecent();
    const panel = await screen.findByRole("region", { name: "Últimos movimientos" });
    await within(panel).findByText("Tinto");
    expect(within(panel).getAllByRole("listitem")).toHaveLength(5);
    expect(within(panel).queryByText("Nómina")).toBeNull();
    expect(within(panel).queryByRole("searchbox")).toBeNull();
  });

  it("opens the whole month by day, in the address and on the same month", async () => {
    showRecent();
    const all = within(await openAll());
    expect(window.location.search).toBe("?mes=2026-12&ver=movimientos");
    expect(all.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Hoy", "Ayer", "Sábado 19 dic", "Domingo 6 dic", "Martes 1 dic",
    ]);
    expect(within(all.getByRole("list", { name: "Hoy" })).getAllByRole("listitem")).toHaveLength(2);
    expect(all.getByRole("searchbox")).toBeInTheDocument();
    expect(all.getByRole("radio", { name: "Ingresos" })).toBeInTheDocument();
  });

  it("closes with Back, without leaving the page", async () => {
    showRecent();
    await openAll();
    window.history.back();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(window.location.pathname + window.location.search).toBe("/personal/finanzas?mes=2026-12");
  });

  it("leaves nothing behind for Back when closed by hand, even with two taps", async () => {
    showRecent();
    const close = within(await openAll()).getByRole("button", { name: "Cerrar" });
    fireEvent.click(close);
    fireEvent.click(close);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(window.location.search).toBe("?mes=2026-12");
    expect(window.location.pathname).toBe("/personal/finanzas");
    expect(window.history.length).toBeGreaterThan(start);
  });

  it("opens straight from the address, and then closes in place", async () => {
    showRecent("/personal/finanzas?mes=2026-12&ver=movimientos");
    fireEvent.click(within(await sheet()).getByRole("button", { name: "Cerrar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(window.location.search).toBe("?mes=2026-12");
  });

  it("closes only the panel on top with Escape", async () => {
    showRecent();
    const all = within(await openAll());

    fireEvent.click(all.getByRole("button", { name: "Filtros" }));
    expect(screen.getAllByRole("dialog")).toHaveLength(2);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Filtros" })).toBeNull());
    expect(await sheet()).toBeInTheDocument();

    fireEvent.click(all.getByRole("button", { name: /^Tinto/ }));
    expect(screen.getByRole("dialog", { name: "Movimiento" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Movimiento" })).toBeNull());
    expect(await sheet()).toBeInTheDocument();
  });

  it("closes the month with Escape right after deleting one of its movements", async () => {
    stuckAfterDelete = true;
    showRecent();
    const all = await openAll();
    // Pressed the very moment the row goes: not even one paint later.
    const pressed = new Promise<void>((resolve) => {
      const watcher = new MutationObserver(() => {
        if (within(all).queryByText("Tinto")) return;
        watcher.disconnect();
        expect(screen.getAllByRole("dialog")).toEqual([all]);
        expect(all).toHaveFocus();
        fireEvent.keyDown(document.activeElement!, { key: "Escape" });
        resolve();
      });
      watcher.observe(all, { childList: true, subtree: true });
    });
    await deleteFrom(all, /^Tinto/);
    await pressed;
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(window.location.search).toBe("?mes=2026-12");
  });

  it("keeps the table for who prefers it", async () => {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, "table");
    showRecent();
    const all = within(await openAll());
    expect(within(all.getByRole("table")).getAllByRole("row")).toHaveLength(7);
  });

  it("invites to record the first movement of an empty month", async () => {
    items = [];
    showRecent();
    expect(await screen.findByRole("button", { name: "Registrar el primero" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Ver/ })).toBeNull();
  });
});

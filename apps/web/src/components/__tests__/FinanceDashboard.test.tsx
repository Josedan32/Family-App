import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VIEW_MODE_STORAGE_KEY } from "@/lib/viewMode";
import { monthPlan } from "@/test/plan";
import { financeOverview } from "@/test/financeOverview";

vi.mock("next/navigation", async () => ({
  usePathname: () => "/personal/finanzas",
  useSearchParams: (await import("@/test/browserSearch")).useBrowserSearch,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

import { HubBottomBar } from "../hub/HubBottomBar";
import { FinanceDashboard } from "../personalFinance/FinanceDashboard";
import type { FinanceOverview } from "../personalFinance/useFinanceOverview";

let requests: string[];
let overviewFails: boolean;
let overview: FinanceOverview;
let upcoming: unknown[];

function show({ wide }: { wide: boolean }) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("min-width") ? wide : query.includes("reduced-motion"),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <FinanceDashboard thisMonth="2026-09" currency="COP" />
      {wide ? null : <HubBottomBar />}
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  visit("");
  requests = [];
  overviewFails = false;
  overview = financeOverview();
  upcoming = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url).replace("/api/proxy", "");
      requests.push(`${init?.method ?? "GET"} ${path}`);
      const reply = (status: number, body: unknown) => ({
        ok: status < 400, status, json: async () => body,
      });
      if (path.includes("finance-overview")) {
        return overviewFails ? reply(500, null) : reply(200, overview);
      }
      if (path.startsWith("/me/hub/plan/")) return reply(200, []);
      if (path.startsWith("/me/hub/plan")) return reply(200, monthPlan({ starts_month: null, sections: [] }));
      if (path === "/me/hub/upcoming") return reply(200, { items: upcoming });
      if (path === "/me/savings-goals" || path === "/me/credit-cards") return reply(200, []);
      if (path.startsWith("/categories")) {
        return reply(200, [
          { id: "c1", name: "Comida", kind: "expense", is_contribution_category: false },
        ]);
      }
      if (init?.method === "POST") return reply(201, { id: "t1" });
      return reply(200, { items: [], next_cursor: null });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const budget = (over: Partial<FinanceOverview["budgets"][number]> = {}) => ({
  category_id: "c1", name: "Comida", limit_minor: 100_000, spent_minor: 50_000,
  card_spent_minor: 0, used_bp: 5_000, over_minor: 0, exceeded: false, ...over,
});
const visit = (search: string) =>
  window.history.pushState(null, "", `/personal/finanzas${search}`);
const reads = () => requests.filter((r) => /period=/.test(r)).sort();

describe("FinanceDashboard", () => {
  it("reads the month in the address", async () => {
    visit("?mes=2026-08");
    show({ wide: true });
    await waitFor(() =>
      expect(reads()).toEqual([
        "GET /me/hub/finance-overview?period=2026-08",
        "GET /me/transactions?period=2026-08&limit=200",
      ]),
    );
    expect(screen.getByRole("button", { name: "Agosto 2026" })).toBeInTheDocument();
  });

  it("falls back to this month when the address makes no sense", async () => {
    visit("?mes=2026-13");
    show({ wide: true });
    await waitFor(() => expect(reads()).toHaveLength(2));
    expect(reads().every((r) => r.includes("period=2026-09"))).toBe(true);
  });

  it("leaves the other sections to the menu", () => {
    show({ wide: true });
    expect(screen.queryByRole("navigation")).toBeNull();
    for (const label of ["Ahorros", "Deudas", "Tarjetas", "Préstamos"]) {
      expect(screen.queryByRole("link", { name: label })).toBeNull();
    }
  });

  it("stays usable when the overview fails", async () => {
    overviewFails = true;
    show({ wide: true });
    expect((await screen.findAllByRole("button", { name: "Reintentar" })).length).toBeGreaterThan(0);
    expect(screen.getByText("Aún no hay movimientos este mes.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nuevo movimiento" })).toBeInTheDocument();
  });

  it.each(["cards", "table"])("looks the same in the %s view mode", async (mode) => {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
    show({ wide: true });
    const panel = await screen.findByRole("region", { name: "Movimientos" });
    expect(panel.parentElement).toHaveClass("xl:relative");
    expect(within(panel).queryByRole("table")).toBeNull();
  });

  it.each([
    ["healthy", "Saludable"],
    ["tight", "Ajustado"],
    ["overspent", "En descubierto"],
  ] as const)("says how the month is going (%s)", async (status, label) => {
    overview = financeOverview();
    overview.summary.status = status;
    show({ wide: true });
    const left = screen.getByRole("region", { name: "Te queda este mes" });
    expect(await within(left).findByText(label)).toBeInTheDocument();
  });

  it("keeps the form out of the way until it is asked for", async () => {
    show({ wide: true });
    expect(screen.queryByRole("form", { name: "Registrar movimiento" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Nuevo movimiento" }));
    const dialog = await screen.findByRole("dialog", { name: "Nuevo movimiento" });
    expect(within(dialog).getByRole("form", { name: "Registrar movimiento" })).toBeInTheDocument();
  });

  it.each([
    ["Gasto", "expense"],
    ["Ingreso", "income"],
  ])("opens the form on what the quick action says (%s)", async (label, kind) => {
    show({ wide: true });
    const left = screen.getByRole("region", { name: "Te queda este mes" });
    fireEvent.click(within(left).getByRole("button", { name: label }));
    const dialog = await screen.findByRole("dialog", { name: "Nuevo movimiento" });
    expect(within(dialog).getByRole("radio", { name: label })).toBeChecked();
    await waitFor(() => expect(requests).toContain(`GET /categories?kind=${kind}`));
  });

  it.each([
    ["Abonar ahorro", "Aún no tienes una meta a la que abonar."],
    ["Pagar tarjeta", "Aún no tienes tarjetas registradas."],
  ])("says what is missing for %s", async (label, message) => {
    show({ wide: true });
    fireEvent.click(screen.getByRole("button", { name: label }));
    const dialog = await screen.findByRole("dialog", { name: label });
    expect(await within(dialog).findByText(message)).toBeInTheDocument();
  });

  it("lists what is due, with the brand it recognizes", async () => {
    upcoming = [
      {
        kind: "recurring", source_id: "t9", name: "Netflix", due_on: "2026-09-30",
        amount_minor: 30_000, currency: "COP", category: null, frequency: "monthly",
        overdue: false,
      },
    ];
    show({ wide: true });
    const list = await screen.findByRole("list", { name: "Próximos pagos" });
    expect(within(list).getByText("Netflix")).toBeInTheDocument();
    expect(list.querySelector('[data-merchant="netflix"]')).not.toBeNull();

    // It is a rule, not a movement: it opens where rules are paused and edited.
    fireEvent.click(within(list).getByRole("button", { name: /Netflix/ }));
    expect(screen.getByRole("dialog", { name: "Recurrentes" })).toBeInTheDocument();
  });

  it("says how many budgets are over their limit, and leads to them", async () => {
    overview.budgets = [budget({ exceeded: true }), budget({ category_id: "c2", name: "Ropa" })];
    show({ wide: false });
    expect(await screen.findByRole("link", { name: "1 presupuesto superado" })).toHaveAttribute(
      "href",
      `/personal/presupuestos?vista=categorias&mes=${overview.period}`,
    );
  });

  it("says nothing about budgets when none is over", async () => {
    overview.budgets = [budget()];
    show({ wide: false });
    await screen.findByText("Cómo se calcula");
    expect(screen.queryByText(/presupuestos? superados?/)).toBeNull();
  });

  it("opens quick entry in a sheet on a phone and closes it once saved", async () => {
    visit("?mes=2026-08");
    show({ wide: false });
    expect(screen.queryByRole("form", { name: "Registrar movimiento" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Registrar movimiento" }));
    expect(window.location.search).toBe("?mes=2026-08&registrar=1");

    const dialog = screen.getByRole("dialog", { name: "Nuevo movimiento" });
    fireEvent.click(await within(dialog).findByRole("radio", { name: "Comida" }));
    fireEvent.change(within(dialog).getByLabelText("Monto"), { target: { value: "5000" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Agregar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(requests).toContain("POST /me/transactions");
    expect(window.location.search).toBe("?mes=2026-08");
  });

  it("opens quick entry from the address, as the other sections ask for it", async () => {
    visit("?registrar=1");
    show({ wide: false });
    const dialog = screen.getByRole("dialog", { name: "Nuevo movimiento" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cerrar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(window.location.search).toBe("");
  });

  it("goes from an empty month's list to quick entry, and Back closes it", async () => {
    show({ wide: false });
    await screen.findByText("Aún no hay movimientos este mes.");
    act(() => window.history.pushState({ fhPanel: "ver" }, "", "?ver=movimientos"));
    const list = await screen.findByRole("dialog", { name: "Movimientos" });
    fireEvent.click(within(list).getByRole("button", { name: "Registrar el primero" }));
    expect(await screen.findByRole("dialog", { name: "Nuevo movimiento" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
    expect(window.location.search).toBe("?registrar=1");
    window.history.back();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(window.location.search).toBe("");
  });

  it("orders a phone from the figure that matters to the detail", async () => {
    show({ wide: false });
    await screen.findByRole("region", { name: "Te queda este mes" });
    expect(screen.getAllByRole("region").map((r) => r.querySelector("h2")!.textContent)).toEqual([
      "Te queda este mes", "Próximos pagos", "Metas de ahorro", "Últimos movimientos",
      "En qué se fue",
    ]);
  });
});

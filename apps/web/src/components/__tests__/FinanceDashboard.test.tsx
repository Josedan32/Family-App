import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VIEW_MODE_STORAGE_KEY } from "@/lib/viewMode";
import { financeOverview } from "@/test/financeOverview";

let search = "";
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

import { FinanceDashboard } from "../personalFinance/FinanceDashboard";
import type { FinanceOverview } from "../personalFinance/useFinanceOverview";

let requests: string[];
let overviewFails: boolean;
let overview: FinanceOverview;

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
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  search = "";
  requests = [];
  overviewFails = false;
  overview = financeOverview();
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

const reads = () => requests.filter((r) => /period=/.test(r)).sort();

describe("FinanceDashboard", () => {
  it("reads the month in the address", async () => {
    search = "mes=2026-08";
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
    search = "mes=2026-13";
    show({ wide: true });
    await waitFor(() => expect(reads()).toHaveLength(2));
    expect(reads().every((r) => r.includes("period=2026-09"))).toBe(true);
  });

  it("leads to what this page does not cover", () => {
    show({ wide: true });
    const nav = screen.getByRole("navigation", { name: "Más de tus finanzas" });
    expect(
      within(nav).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]),
    ).toEqual([
      ["Ahorros", "/finanzas?tab=savings"],
      ["Deudas", "/finanzas?tab=debts"],
      ["Tarjetas", "/finanzas/tarjetas"],
      ["Préstamos", "/finanzas/prestamos"],
    ]);
  });

  it("stays usable when the overview fails", async () => {
    overviewFails = true;
    show({ wide: true });
    expect((await screen.findAllByRole("button", { name: "Reintentar" })).length).toBeGreaterThan(0);
    expect(screen.getByText("Aún no hay movimientos este mes.")).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Registrar movimiento" })).toBeInTheDocument();
  });

  it.each([
    ["cards", "xl:col-span-1"],
    ["table", "xl:col-span-2"],
  ])("gives the movements the room their view needs (%s)", async (mode, span) => {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
    show({ wide: true });
    const panel = await screen.findByRole("region", { name: "Movimientos" });
    expect(panel.parentElement).toHaveClass(span);
  });

  it.each([
    ["healthy", "Saludable"],
    ["tight", "Ajustado"],
    ["overspent", "En descubierto"],
  ] as const)("says how the month is going (%s)", async (status, label) => {
    overview = financeOverview();
    overview.summary.status = status;
    show({ wide: true });
    const left = screen.getByRole("group", { name: "Te queda" });
    expect(await within(left).findByText(label)).toBeInTheDocument();
  });

  it("mounts a single quick entry on a wide screen", () => {
    show({ wide: true });
    expect(screen.getAllByRole("form", { name: "Registrar movimiento" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Registrar movimiento" })).toBeNull();
  });

  it("opens quick entry in a sheet on a phone and closes it once saved", async () => {
    show({ wide: false });
    expect(screen.queryByRole("form", { name: "Registrar movimiento" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Registrar movimiento" }));

    const dialog = screen.getByRole("dialog", { name: "Registrar" });
    fireEvent.click(await within(dialog).findByRole("radio", { name: "Comida" }));
    fireEvent.change(within(dialog).getByLabelText("Monto"), { target: { value: "5000" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Agregar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(requests).toContain("POST /me/transactions");
  });
});
